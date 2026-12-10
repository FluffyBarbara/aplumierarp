using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Google.Cloud.Firestore;
using GTANetworkAPI;
using NeptuneEvo.Handles;
using NeptuneEvo.Players;
using NeptuneEvo.Players.Models;
using NeptuneEvo.Character;
using NeptuneEvo.Character.Models;
using NeptuneEvo.Chars;
using NeptuneEvo.Functions;
using NeptuneEvo.Fractions;
using NeptuneEvo.Fractions.Models;
using NeptuneEvo.Fractions.Player;
using NeptuneEvo.Players.Phone.Messages.Models;
using NeptuneEvo.MoneySystem;
using Redage.SDK;

namespace NeptuneEvo.Core
{
    /// <summary>
    /// Firebase/Firestore bridge. It has no public HTTP listener and makes only outbound
    /// HTTPS requests to Google Cloud. The service-account JSON stays on the game server.
    /// </summary>
    class FirebaseAdminBridge : Script
    {
        private const string ProjectId = "aplumeriapanel";
        private static readonly nLog Log = new nLog("Core.FirebaseAdminBridge");
        private static readonly Dictionary<string, int> ActionLevels =
            new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
            {
                { "kick", 2 }, { "mute", 2 }, { "warn", 3 },
                { "ban", 4 }, { "givemoney", 8 }, { "setadminrank", 7 }
            };

        private static readonly object RateLock = new object();
        private static readonly Dictionary<string, Queue<DateTime>> ActionWindows =
            new Dictionary<string, Queue<DateTime>>(StringComparer.OrdinalIgnoreCase);

        private static FirestoreDb _db;
        private static bool _started;

        private sealed class BridgeActionResult
        {
            public bool Ok { get; set; }
            public string Message { get; set; }

            public static BridgeActionResult Success(string message)
            {
                return new BridgeActionResult { Ok = true, Message = message };
            }

            public static BridgeActionResult Failure(string message)
            {
                return new BridgeActionResult { Ok = false, Message = message };
            }
        }

        [ServerEvent(Event.ResourceStart)]
        public void OnResourceStart()
        {
            try
            {
                if (_started) return;

                string credentialsPath = System.IO.Path.Combine("settings", "firebase-service-account.json");
                if (!System.IO.File.Exists(credentialsPath))
                {
                    Log.Write("Firebase bridge is disabled: settings/firebase-service-account.json was not found.");
                    return;
                }

                Environment.SetEnvironmentVariable(
                    "GOOGLE_APPLICATION_CREDENTIALS",
                    System.IO.Path.GetFullPath(credentialsPath));

                _db = FirestoreDb.Create(ProjectId);
                _started = true;

                Task.Run(PublishServerStateLoopAsync);
                Task.Run(ProcessCommandsLoopAsync);
                Log.Write("Firebase admin bridge connected to Firestore project " + ProjectId + ".");
            }
            catch (Exception e)
            {
                _started = false;
                _db = null;
                Log.Write("Firebase admin bridge start failed: " + e);
            }
        }

        [ServerEvent(Event.ResourceStop)]
        public void OnResourceStop()
        {
            _started = false;
            try
            {
                if (_db != null)
                {
                    Task.Run(async () =>
                    {
                        try
                        {
                            await _db.Collection("serverStatus").Document("main").SetAsync(
                                new Dictionary<string, object>
                                {
                                    { "online", false },
                                    { "onlineCount", 0 },
                                    { "updatedAt", Now() }
                                },
                                SetOptions.MergeAll);
                        }
                        catch (Exception e)
                        {
                            Log.Write("Firebase bridge shutdown status update failed: " + e.Message);
                        }
                    });
                }
            }
            catch (Exception e)
            {
                Log.Write("Firebase bridge stop failed: " + e.Message);
            }
        }

        private static Timestamp Now()
        {
            return Timestamp.FromDateTime(DateTime.UtcNow);
        }

        private static async Task PublishServerStateLoopAsync()
        {
            while (_started && _db != null)
            {
                try
                {
                    List<Dictionary<string, object>> onlinePlayers =
                        await RunOnGameThread(() => GetOnlinePlayers().Select(player =>
                        {
                            CharacterData character = player.GetCharacterData();
                            return new Dictionary<string, object>
                            {
                                { "sid", player.SID },
                                { "uuid", character.UUID },
                                { "name", player.Name ?? "" },
                                { "adminLevel", character.AdminLVL },
                                { "money", character.Money },
                                { "online", true },
                                { "updatedAt", Now() }
                            };
                        }).ToList());

                    HashSet<string> activeIds = new HashSet<string>(StringComparer.Ordinal);
                    foreach (Dictionary<string, object> player in onlinePlayers)
                    {
                        string sid = Convert.ToString(player["sid"]);
                        activeIds.Add(sid);
                        await _db.Collection("serverPlayers").Document(sid).SetAsync(player, SetOptions.MergeAll);
                    }

                    QuerySnapshot oldOnline = await _db.Collection("serverPlayers")
                        .WhereEqualTo("online", true)
                        .GetSnapshotAsync();

                    foreach (DocumentSnapshot oldPlayer in oldOnline.Documents)
                    {
                        if (!activeIds.Contains(oldPlayer.Id))
                        {
                            await oldPlayer.Reference.SetAsync(
                                new Dictionary<string, object>
                                {
                                    { "online", false },
                                    { "updatedAt", Now() }
                                },
                                SetOptions.MergeAll);
                        }
                    }

                    await _db.Collection("serverStatus").Document("main").SetAsync(
                        new Dictionary<string, object>
                        {
                            { "online", true },
                            { "onlineCount", onlinePlayers.Count },
                            { "serverName", "Lumiera RP" },
                            { "updatedAt", Now() }
                        },
                        SetOptions.MergeAll);
                }
                catch (Exception e)
                {
                    Log.Write("Firebase server-state sync failed: " + e.Message);
                }

                await Task.Delay(TimeSpan.FromSeconds(5));
            }
        }

        private static async Task ProcessCommandsLoopAsync()
        {
            while (_started && _db != null)
            {
                try
                {
                    QuerySnapshot pending = await _db.Collection("adminCommands")
                        .WhereEqualTo("status", "pending")
                        .Limit(10)
                        .GetSnapshotAsync();

                    foreach (DocumentSnapshot command in pending.Documents)
                    {
                        if (!_started) break;
                        await ProcessCommandAsync(command);
                    }
                }
                catch (Exception e)
                {
                    Log.Write("Firebase command queue poll failed: " + e.Message);
                }

                await Task.Delay(TimeSpan.FromSeconds(1));
            }
        }

        private static async Task ProcessCommandAsync(DocumentSnapshot queued)
        {
            DocumentReference commandRef = queued.Reference;
            bool claimed = false;

            try
            {
                claimed = await _db.RunTransactionAsync(async transaction =>
                {
                    DocumentSnapshot current = await transaction.GetSnapshotAsync(commandRef);
                    if (!current.Exists || ReadString(current, "status") != "pending")
                        return false;

                    transaction.Update(commandRef, new Dictionary<string, object>
                    {
                        { "status", "processing" },
                        { "processingAt", Now() }
                    });
                    return true;
                });

                if (!claimed) return;

                string actorUid = ReadString(queued, "actorUid");
                bool isFounder = string.Equals(actorUid, "fwSPX02fSNUlWk8jLdenR8cYJpk1", StringComparison.Ordinal);
                DocumentSnapshot admin = await _db.Collection("admins").Document(actorUid).GetSnapshotAsync();

                if (string.IsNullOrWhiteSpace(actorUid) || (!isFounder &&
                    (!admin.Exists || !admin.ContainsField("enabled") || !admin.GetValue<bool>("enabled"))))
                {
                    await FinishCommandAsync(commandRef, false, "Учётная запись веб-администратора отключена.");
                    return;
                }

                int actorLevel = isFounder ? 9 : ReadInt(admin, "level");
                string actorName = CleanActorName(isFounder
                    ? (admin.Exists ? ReadString(admin, "name") : "Основатель Lumiera RP")
                    : ReadString(admin, "name"));
                if (string.IsNullOrWhiteSpace(actorName) && isFounder)
                    actorName = "Основатель Lumiera RP";
                string type = ReadString(queued, "type").Trim().ToLowerInvariant();
                int sid = ReadInt(queued, "sid");
                string reason = CleanReason(ReadString(queued, "reason"));
                int duration = ReadInt(queued, "duration");
                int amount = ReadInt(queued, "amount");
                int rank = ReadInt(queued, "rank");

                int requiredLevel;
                if (actorLevel < 1 || actorLevel > 9 || string.IsNullOrWhiteSpace(actorName))
                {
                    await FinishCommandAsync(commandRef, false, "Некорректный профиль веб-администратора в Firestore.");
                    return;
                }

                if (!ActionLevels.TryGetValue(type, out requiredLevel))
                {
                    await FinishCommandAsync(commandRef, false, "Неизвестное административное действие.");
                    return;
                }

                if (actorLevel < requiredLevel)
                {
                    await FinishCommandAsync(commandRef, false, "Недостаточно прав для этого действия.");
                    return;
                }

                if (sid < 0)
                {
                    await FinishCommandAsync(commandRef, false, "Некорректный SID игрока.");
                    return;
                }

                if (new[] { "kick", "mute", "warn", "ban" }.Contains(type) &&
                    (string.IsNullOrWhiteSpace(reason) || !IsReasonAllowed(reason)))
                {
                    await FinishCommandAsync(commandRef, false, "Причина отсутствует или содержит запрещённый текст.");
                    return;
                }

                if (!AllowAction(actorUid))
                {
                    await FinishCommandAsync(commandRef, false, "Слишком много действий за короткое время. Повтори попытку позже.");
                    return;
                }

                BridgeActionResult result = await RunOnGameThread(() =>
                    ExecuteAction(type, sid, actorName, actorLevel, reason, duration, amount, rank));

                await FinishCommandAsync(commandRef, result.Ok, result.Message,
                    actorUid, actorName, actorLevel, type, sid);
            }
            catch (Exception e)
            {
                Log.Write("Firebase command execution failed: " + e);
                if (claimed)
                {
                    await FinishCommandAsync(commandRef, false, "Внутренняя ошибка выполнения команды: " + e.Message);
                }
            }
        }

        private static async Task FinishCommandAsync(
            DocumentReference commandRef,
            bool ok,
            string message,
            string actorUid = "",
            string actorName = "",
            int actorLevel = 0,
            string action = "",
            int targetSid = -1)
        {
            string safeMessage = CleanReason(message);
            await commandRef.SetAsync(new Dictionary<string, object>
            {
                { "status", ok ? "completed" : "failed" },
                { "message", safeMessage },
                { "completedAt", Now() }
            }, SetOptions.MergeAll);

            try
            {
                await _db.Collection("adminAudit").AddAsync(new Dictionary<string, object>
                {
                    { "actorUid", actorUid },
                    { "actorName", actorName },
                    { "actorLevel", actorLevel },
                    { "action", action },
                    { "targetSid", targetSid },
                    { "result", ok ? "success" : "failed" },
                    { "message", safeMessage },
                    { "createdAt", Now() }
                });
            }
            catch (Exception e)
            {
                Log.Write("Firebase audit write failed: " + e.Message);
            }
        }

        private static string ReadString(DocumentSnapshot snapshot, string field)
        {
            if (snapshot == null || !snapshot.Exists || !snapshot.ContainsField(field)) return "";
            object value = snapshot.GetValue<object>(field);
            return value == null ? "" : Convert.ToString(value);
        }

        private static int ReadInt(DocumentSnapshot snapshot, string field)
        {
            if (snapshot == null || !snapshot.Exists || !snapshot.ContainsField(field)) return 0;
            object value = snapshot.GetValue<object>(field);
            if (value == null) return 0;
            return Convert.ToInt32(value);
        }

        private static List<ExtPlayer> GetOnlinePlayers()
        {
            return NAPI.Pools.GetAllPlayers()
                .OfType<ExtPlayer>()
                .Where(player => player != null && player.IsCharacterData())
                .ToList();
        }

        private static Task<T> RunOnGameThread<T>(Func<T> callback)
        {
            var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
            try
            {
                NAPI.Task.Run(() =>
                {
                    try { completion.TrySetResult(callback()); }
                    catch (Exception e) { completion.TrySetException(e); }
                });
            }
            catch (Exception e)
            {
                completion.TrySetException(e);
            }
            return completion.Task;
        }

        private static bool AllowAction(string actorUid)
        {
            lock (RateLock)
            {
                DateTime cutoff = DateTime.UtcNow.AddMinutes(-1);
                Queue<DateTime> queue;
                if (!ActionWindows.TryGetValue(actorUid, out queue))
                {
                    queue = new Queue<DateTime>();
                    ActionWindows[actorUid] = queue;
                }

                while (queue.Count > 0 && queue.Peek() < cutoff)
                    queue.Dequeue();

                if (queue.Count >= 30) return false;
                queue.Enqueue(DateTime.UtcNow);
                return true;
            }
        }

        private static string CleanActorName(string value)
        {
            string name = (value ?? "").Replace("\r", "").Replace("\n", "").Trim();
            if (name.Length > 80) name = name.Substring(0, 80);
            return name;
        }

        private static string CleanReason(string value)
        {
            string reason = new string((value ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
            if (reason.Length > 160) reason = reason.Substring(0, 160);
            return reason;
        }

        private static bool IsReasonAllowed(string reason)
        {
            if (string.IsNullOrWhiteSpace(reason)) return false;
            try
            {
                return Main.stringGlobalBlock == null ||
                    !Main.stringGlobalBlock.Any(block =>
                        !string.IsNullOrEmpty(block) &&
                        reason.IndexOf(block, StringComparison.OrdinalIgnoreCase) >= 0);
            }
            catch
            {
                return true;
            }
        }

        private static BridgeActionResult ExecuteAction(
            string type, int sid, string actorName, int actorLevel,
            string reason, int duration, int amount, int rank)
        {
            ExtPlayer target = GetOnlinePlayers().FirstOrDefault(player => player.SID == sid);
            if (target == null)
                return BridgeActionResult.Failure("Игрок с таким SID не найден или уже вышел с сервера.");

            CharacterData character = target.GetCharacterData();
            SessionData session = target.GetSessionData();
            if (character == null || session == null)
                return BridgeActionResult.Failure("Данные игрока ещё не загружены.");

            if (Main.IsProjectFounder(target) || character.AdminLVL >= actorLevel)
                return BridgeActionResult.Failure("Нельзя выполнить это действие в отношении основателя или администратора равного/выше уровня.");

            if (new[] { "kick", "mute", "warn", "ban" }.Contains(type) && !IsReasonAllowed(reason))
                return BridgeActionResult.Failure("Причина отсутствует или содержит запрещённый текст.");

            switch (type)
            {
                case "kick":
                    Trigger.SendPunishment($"{CommandsAccess.AdminPrefix}{actorName} кикнул игрока {target.Name}({target.SID}). Причина: {reason}", target);
                    GameLog.Admin(actorName, $"webKick({reason})", target.Name);
                    NAPI.Player.KickPlayer(target, reason);
                    return BridgeActionResult.Success("Игрок отключён от сервера.");

                case "mute":
                    if (duration < 5 || duration > 10080)
                        return BridgeActionResult.Failure("Срок мута должен быть от 5 до 10080 минут.");

                    character.Unmute = duration * 60;
                    character.VoiceMuted = true;
                    if (session.TimersData.MuteTimer != null)
                        Timers.Stop(session.TimersData.MuteTimer);
                    session.TimersData.MuteTimer = Timers.Start(1000, () => Admin.timer_mute(target));
                    target.SetSharedData("vmuted", true);

                    Trigger.SendPunishment($"{CommandsAccess.AdminPrefix}{actorName} выдал мут игроку {target.Name}({target.SID}) на {duration} минут. Причина: {reason}", target);
                    GameLog.Admin(actorName, $"webMute({duration}, {reason})", target.Name);
                    Players.Phone.Messages.Repository.AddSystemMessage(
                        target,
                        (int)DefaultNumber.RedAge,
                        $"Администратор {actorName} выдал Вам мут на {duration} минут. Причина: {reason}",
                        DateTime.Now);
                    return BridgeActionResult.Success("Мут выдан на " + duration + " минут.");

                case "warn":
                    if (character.Warns < 0 || character.Warns >= 3)
                        return BridgeActionResult.Failure("У игрока достигнут предел предупреждений. Обнови данные игрока и проверь его наказания.");

                    if (character.WarnInfo == null)
                        character.WarnInfo = new WarnInfo();

                    character.WarnInfo.Admin[character.Warns] = actorName;
                    character.WarnInfo.Reason[character.Warns] = reason;
                    character.WarnInfo.Date[character.Warns] = DateTime.Now.ToString("dd.MM.yyyy HH:mm:ss");
                    character.Warns++;
                    character.Unwarn = DateTime.Now.AddDays(14);

                    if (target.GetFractionId() > 0)
                        Fractions.Table.Logs.Repository.AddLogs(target, FractionLogsType.UnInvite, "Получил предупреждение");

                    target.RemoveFractionMemberData();
                    target.ClearAccessories();
                    Customization.ApplyCharacter(target);

                    Trigger.SendPunishment($"{CommandsAccess.AdminPrefix}{actorName} выдал предупреждение игроку {target.Name}({target.SID}). | {character.Warns}/3. Причина: {reason}", target);

                    if (character.Warns >= 3)
                    {
                        DateTime warnBanUntil = DateTime.Now.AddMinutes(43200);
                        character.Warns = 0;
                        character.WarnInfo = new WarnInfo();
                        Ban.Online(target, warnBanUntil, false, "Warns 3/3", "Server");
                    }

                    GameLog.Admin(actorName, $"webWarn({reason})", target.Name);
                    Players.Phone.Messages.Repository.AddSystemMessage(
                        target,
                        (int)DefaultNumber.RedAge,
                        $"{actorName} выдал Вам WARN | {character.Warns}/3. Причина: {reason}",
                        DateTime.Now);
                    target.Kick("Предупреждение");
                    return BridgeActionResult.Success("Предупреждение выдано. Игрок отключён от сервера.");

                case "ban":
                    if (duration < 1 || duration > 3650)
                        return BridgeActionResult.Failure("Срок бана должен быть от 1 до 3650 дней.");

                    DateTime unbanTime = duration >= 3650 ? DateTime.MaxValue : DateTime.Now.AddDays(duration);
                    Ban.Online(target, unbanTime, false, reason, actorName);
                    Trigger.SendPunishment(
                        $"{CommandsAccess.AdminPrefix}{actorName} заблокировал персонажа {target.Name}({target.SID}) на {(duration >= 3650 ? "навсегда" : duration + " дней")}. Причина: {reason}.",
                        target);
                    GameLog.Ban(-2, character.UUID, target.GetAccountData()?.Login ?? "", unbanTime, reason, false);
                    GameLog.Admin(actorName, $"webBan({duration}, {reason})", target.Name);
                    target.Kick(reason);
                    return BridgeActionResult.Success(duration >= 3650 ? "Игрок заблокирован навсегда." : "Игрок заблокирован на " + duration + " дней.");

                case "givemoney":
                    if (amount == 0 || Math.Abs((long)amount) > 1000000)
                        return BridgeActionResult.Failure("Сумма должна быть от -1 000 000 до 1 000 000 и не равна нулю.");

                    if (!Wallet.Change(target, amount))
                        return BridgeActionResult.Failure("Не удалось изменить наличные. Возможно, недостаточно средств или достигнут лимит баланса.");

                    GameLog.Money($"webadmin({actorName})", $"player({character.UUID})", amount, "admin");
                    GameLog.Admin(actorName, $"webGiveMoney({amount})", target.Name);
                    Players.Phone.Messages.Repository.AddSystemMessage(
                        target,
                        (int)DefaultNumber.Bank,
                        amount >= 0
                            ? $"Администратор {actorName} выдал Вам {amount}$."
                            : $"Администратор {actorName} снял с Вашего наличного баланса {Math.Abs((long)amount)}$.",
                        DateTime.Now);
                    return BridgeActionResult.Success(amount >= 0
                        ? "Выдано " + amount + "$ наличными."
                        : "Снято " + Math.Abs((long)amount) + "$ наличными.");

                case "setadminrank":
                    if (character.AdminLVL < 1)
                        return BridgeActionResult.Failure("Игрок не является администратором.");
                    if (rank < 1 || rank > 8 || rank >= actorLevel)
                        return BridgeActionResult.Failure("Новый ранг должен быть от 1 до 8 и ниже твоего уровня.");
                    if (character.AdminLVL >= actorLevel)
                        return BridgeActionResult.Failure("Нельзя менять ранг администратора равного или выше уровня.");

                    character.AdminLVL = rank;
                    target.SetSharedData("ALVL", rank);
                    Character.Save.Repository.SaveAdminLvl(character.UUID, rank);
                    Trigger.SendToAdmins(1, $"~r~[A] Веб-администратор {actorName} установил {target.Name} ({target.SID}) {rank} уровень прав.");
                    GameLog.Admin(actorName, $"webSetAdminRank({rank})", target.Name);
                    Notify.Send(target, NotifyType.Info, NotifyPosition.BottomCenter,
                        $"Веб-администратор {actorName} установил Вам {rank} уровень административных прав.", 3000);
                    return BridgeActionResult.Success("Игроку установлен " + rank + " уровень административных прав.");
            }

            return BridgeActionResult.Failure("Неизвестное действие.");
        }
    }
}
