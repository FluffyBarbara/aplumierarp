using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using GTANetworkAPI;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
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
    /// Loopback-only bridge between the Lumiera RP Node admin panel and the live RAGE:MP server.
    /// The shared token is read from settings/adminWebApi.json and is never compiled into the DLL.
    /// </summary>
    class WebAdminBridge : Script
    {
        private static readonly nLog Log = new nLog("Core.WebAdminBridge");
        private const int MaxBodyBytes = 16384;

        private static readonly Dictionary<string, int> ActionLevels = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
        {
            { "kick", 2 },
            { "mute", 2 },
            { "warn", 3 },
            { "ban", 4 },
            { "givemoney", 8 },
            { "setadminrank", 7 }
        };

        private static readonly object RateLock = new object();
        private static readonly Dictionary<string, Queue<DateTime>> ActionWindows = new Dictionary<string, Queue<DateTime>>(StringComparer.OrdinalIgnoreCase);

        private static HttpListener _listener;
        private static string _token = "";
        private static string _prefix = "";
        private static bool _started;

        private sealed class BridgeActionResult
        {
            public bool Ok { get; set; }
            public int Status { get; set; }
            public string Message { get; set; }

            public static BridgeActionResult Success(string message)
            {
                return new BridgeActionResult { Ok = true, Status = 200, Message = message };
            }

            public static BridgeActionResult Failure(string message, int status = 400)
            {
                return new BridgeActionResult { Ok = false, Status = status, Message = message };
            }
        }

        [ServerEvent(Event.ResourceStart)]
        public void OnResourceStart()
        {
            try
            {
                if (_started) return;

                string configPath = Path.Combine("settings", "adminWebApi.json");
                if (!File.Exists(configPath))
                {
                    Log.Write("LIVE ADMIN bridge is disabled: settings/adminWebApi.json was not found.");
                    return;
                }

                JObject config = JObject.Parse(File.ReadAllText(configPath, Encoding.UTF8));
                bool enabled = config.Value<bool?>("Enabled") ?? false;
                if (!enabled)
                {
                    Log.Write("LIVE ADMIN bridge is disabled in settings/adminWebApi.json.");
                    return;
                }

                _prefix = (config.Value<string>("Prefix") ?? "http://127.0.0.1:8787/").Trim();
                _token = (config.Value<string>("Token") ?? "").Trim();

                Uri uri;
                if (!Uri.TryCreate(_prefix, UriKind.Absolute, out uri) ||
                    !string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) ||
                    !string.Equals(uri.Host, "127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
                    string.IsNullOrWhiteSpace(_token))
                {
                    Log.Write("LIVE ADMIN bridge config rejected: Prefix must use http://127.0.0.1 and Token must not be empty.");
                    _token = "";
                    return;
                }

                if (!_prefix.EndsWith("/", StringComparison.Ordinal))
                    _prefix += "/";

                _listener = new HttpListener();
                _listener.Prefixes.Add(_prefix);
                _listener.Start();
                _started = true;

                Task.Run(ListenLoopAsync);
                Log.Write("LIVE ADMIN bridge listening on " + _prefix);
            }
            catch (Exception e)
            {
                _started = false;
                try { _listener?.Close(); } catch { }
                _listener = null;
                Log.Write("LIVE ADMIN bridge start failed: " + e);
            }
        }

        [ServerEvent(Event.ResourceStop)]
        public void OnResourceStop()
        {
            try
            {
                _started = false;
                if (_listener != null)
                {
                    _listener.Stop();
                    _listener.Close();
                    _listener = null;
                }
                _token = "";
            }
            catch (Exception e)
            {
                Log.Write("LIVE ADMIN bridge stop failed: " + e.Message);
            }
        }

        private static async Task ListenLoopAsync()
        {
            while (_started && _listener != null && _listener.IsListening)
            {
                HttpListenerContext context = null;
                try
                {
                    context = await _listener.GetContextAsync();
                    Task.Run(() => HandleRequestAsync(context));
                }
                catch (HttpListenerException)
                {
                    break;
                }
                catch (ObjectDisposedException)
                {
                    break;
                }
                catch (Exception e)
                {
                    Log.Write("LIVE ADMIN listener loop: " + e.Message);
                    if (context != null)
                    {
                        try { context.Response.Close(); } catch { }
                    }
                }
            }
        }

        private static async Task HandleRequestAsync(HttpListenerContext context)
        {
            try
            {
                HttpListenerRequest request = context.Request;
                string suppliedToken = request.Headers["X-Lumiera-Bridge-Token"];

                if (!TokenEquals(suppliedToken, _token))
                {
                    await WriteJsonAsync(context.Response, 401, new { ok = false, message = "Bridge authentication failed." });
                    return;
                }

                string path = (request.Url == null ? "" : request.Url.AbsolutePath).TrimEnd('/').ToLowerInvariant();

                if (request.HttpMethod == "GET" && path == "/health")
                {
                    int online = await RunOnGameThread(() => GetOnlinePlayers().Count);
                    await WriteJsonAsync(context.Response, 200, new
                    {
                        ok = true,
                        data = new { server = "NeptuneEvo", playersOnline = online }
                    });
                    return;
                }

                if (request.HttpMethod == "GET" && path == "/players")
                {
                    var players = await RunOnGameThread(() => GetOnlinePlayers().Select(player =>
                    {
                        CharacterData character = player.GetCharacterData();
                        return new
                        {
                            sid = player.SID,
                            uuid = character.UUID,
                            name = player.Name,
                            adminLevel = character.AdminLVL,
                            money = character.Money
                        };
                    }).ToArray());

                    await WriteJsonAsync(context.Response, 200, new
                    {
                        ok = true,
                        data = new { online = players.Length, players = players }
                    });
                    return;
                }

                if (request.HttpMethod == "POST" && path == "/action")
                {
                    string json = await ReadBodyAsync(request);
                    JObject body = JObject.Parse(json);

                    string type = (body.Value<string>("type") ?? "").Trim().ToLowerInvariant();
                    string actorName = CleanActorName(body.Value<string>("actorName"));
                    int actorLevel = body.Value<int?>("actorLevel") ?? 0;
                    int sid = body.Value<int?>("sid") ?? -1;
                    string reason = CleanReason(body.Value<string>("reason"));
                    int duration = body.Value<int?>("duration") ?? 0;
                    int amount = body.Value<int?>("amount") ?? 0;
                    int rank = body.Value<int?>("rank") ?? 0;

                    if (string.IsNullOrWhiteSpace(actorName) || actorLevel < 1 || actorLevel > 9)
                    {
                        await WriteJsonAsync(context.Response, 400, new { ok = false, message = "Некорректные данные веб-администратора." });
                        return;
                    }

                    int requiredLevel;
                    if (!ActionLevels.TryGetValue(type, out requiredLevel))
                    {
                        await WriteJsonAsync(context.Response, 400, new { ok = false, message = "Неизвестное действие." });
                        return;
                    }

                    if (actorLevel < requiredLevel)
                    {
                        await WriteJsonAsync(context.Response, 403, new { ok = false, message = "Недостаточно прав для этого действия." });
                        return;
                    }

                    if (sid < 0)
                    {
                        await WriteJsonAsync(context.Response, 400, new { ok = false, message = "Некорректный SID игрока." });
                        return;
                    }

                    if (new[] { "kick", "mute", "warn", "ban" }.Contains(type) && string.IsNullOrWhiteSpace(reason))
                    {
                        await WriteJsonAsync(context.Response, 400, new { ok = false, message = "Укажи причину наказания." });
                        return;
                    }

                    if (!AllowAction(actorName))
                    {
                        await WriteJsonAsync(context.Response, 429, new { ok = false, message = "Слишком много действий за короткое время. Повтори попытку позже." });
                        return;
                    }

                    BridgeActionResult result = await RunOnGameThread(() =>
                        ExecuteAction(type, sid, actorName, actorLevel, reason, duration, amount, rank));

                    await WriteJsonAsync(context.Response, result.Status, new
                    {
                        ok = result.Ok,
                        message = result.Message
                    });
                    return;
                }

                await WriteJsonAsync(context.Response, 404, new { ok = false, message = "Bridge route not found." });
            }
            catch (InvalidDataException e)
            {
                await TryWriteErrorAsync(context.Response, 413, e.Message);
            }
            catch (JsonException)
            {
                await TryWriteErrorAsync(context.Response, 400, "Некорректный JSON запроса.");
            }
            catch (Exception e)
            {
                Log.Write("LIVE ADMIN request failed: " + e);
                await TryWriteErrorAsync(context.Response, 500, "Внутренняя ошибка игрового моста.");
            }
            finally
            {
                try { context.Response.Close(); } catch { }
            }
        }

        private static async Task<string> ReadBodyAsync(HttpListenerRequest request)
        {
            using (var stream = new MemoryStream())
            {
                byte[] buffer = new byte[4096];
                int total = 0;
                int read;
                while ((read = await request.InputStream.ReadAsync(buffer, 0, buffer.Length)) > 0)
                {
                    total += read;
                    if (total > MaxBodyBytes)
                        throw new InvalidDataException("Слишком большой запрос.");
                    stream.Write(buffer, 0, read);
                }
                return Encoding.UTF8.GetString(stream.ToArray());
            }
        }

        private static Task WriteJsonAsync(HttpListenerResponse response, int status, object payload)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(JsonConvert.SerializeObject(payload));
            response.StatusCode = status;
            response.ContentType = "application/json; charset=utf-8";
            response.ContentLength64 = bytes.Length;
            response.Headers["Cache-Control"] = "no-store";
            response.Headers["X-Content-Type-Options"] = "nosniff";
            return response.OutputStream.WriteAsync(bytes, 0, bytes.Length);
        }

        private static async Task TryWriteErrorAsync(HttpListenerResponse response, int status, string message)
        {
            try { await WriteJsonAsync(response, status, new { ok = false, message = message }); }
            catch { }
        }

        private static bool TokenEquals(string left, string right)
        {
            if (string.IsNullOrEmpty(left) || string.IsNullOrEmpty(right)) return false;
            byte[] a = Encoding.UTF8.GetBytes(left);
            byte[] b = Encoding.UTF8.GetBytes(right);
            return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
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

        private static bool AllowAction(string actorName)
        {
            lock (RateLock)
            {
                DateTime cutoff = DateTime.UtcNow.AddMinutes(-1);
                Queue<DateTime> queue;
                if (!ActionWindows.TryGetValue(actorName, out queue))
                {
                    queue = new Queue<DateTime>();
                    ActionWindows[actorName] = queue;
                }

                while (queue.Count > 0 && queue.Peek() < cutoff)
                    queue.Dequeue();

                if (queue.Count >= 30)
                    return false;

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

        private static BridgeActionResult ExecuteAction(string type, int sid, string actorName, int actorLevel, string reason, int duration, int amount, int rank)
        {
            ExtPlayer target = GetOnlinePlayers().FirstOrDefault(player => player.SID == sid);
            if (target == null)
                return BridgeActionResult.Failure("Игрок с таким SID не найден или уже вышел с сервера.", 404);

            CharacterData character = target.GetCharacterData();
            SessionData session = target.GetSessionData();
            if (character == null || session == null)
                return BridgeActionResult.Failure("Данные игрока ещё не загружены.", 409);

            if (Main.IsProjectFounder(target) || character.AdminLVL >= actorLevel)
                return BridgeActionResult.Failure("Нельзя выполнить это действие в отношении основателя или администратора равного/выше уровня.", 403);

            if (new[] { "kick", "mute", "warn", "ban" }.Contains(type) && !IsReasonAllowed(reason))
                return BridgeActionResult.Failure("Причина отсутствует или содержит запрещённый текст.", 400);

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
                        return BridgeActionResult.Failure("У игрока достигнут предел предупреждений. Обнови данные игрока и проверь его наказания.", 409);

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
                        return BridgeActionResult.Failure("Не удалось изменить наличные. Возможно, недостаточно средств или достигнут лимит баланса.", 409);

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
                        return BridgeActionResult.Failure("Игрок не является администратором.", 409);
                    if (rank < 1 || rank > 8 || rank >= actorLevel)
                        return BridgeActionResult.Failure("Новый ранг должен быть от 1 до 8 и ниже твоего уровня.");
                    if (character.AdminLVL >= actorLevel)
                        return BridgeActionResult.Failure("Нельзя менять ранг администратора равного или выше уровня.", 403);

                    character.AdminLVL = rank;
                    target.SetSharedData("ALVL", rank);
                    Character.Save.Repository.SaveAdminLvl(character.UUID, rank);
                    Trigger.SendToAdmins(1, $"~r~[A] Веб-администратор {actorName} установил {target.Name} ({target.SID}) {rank} уровень прав.");
                    GameLog.Admin(actorName, $"webSetAdminRank({rank})", target.Name);
                    Notify.Send(target, NotifyType.Info, NotifyPosition.BottomCenter, $"Веб-администратор {actorName} установил Вам {rank} уровень административных прав.", 3000);
                    return BridgeActionResult.Success("Игроку установлен " + rank + " уровень административных прав.");
            }

            return BridgeActionResult.Failure("Неизвестное действие.");
        }
    }
}