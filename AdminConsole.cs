using System;
using System.Collections.Generic;
using System.Data;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using GTANetworkAPI;
using MySqlConnector;
using NeptuneEvo.Accounts;
using NeptuneEvo.Character;
using NeptuneEvo.Character.Models;
using NeptuneEvo.Core;
using NeptuneEvo.Fractions.Models;
using NeptuneEvo.Fractions.Player;
using NeptuneEvo.Functions;
using NeptuneEvo.Handles;
using NeptuneEvo.Players;
using NeptuneEvo.VehicleData.LocalData.Models;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Redage.SDK;

namespace NeptuneEvo.Fractions
{
    class AdminConsoleSystem : Script
    {
        private static readonly nLog Log = new nLog("Fractions.AdminConsoleSystem");

        private const string PasswordPath = "settings/adminConsolePasswords.json";
        private const int MinAdminLevel = 1;
        private const int FullAdminLevel = 5;

        private static Dictionary<string, string> AdminPasswords = new Dictionary<string, string>();

        [ServerEvent(Event.ResourceStart)]
        public void OnResourceStart()
        {
            LoadPasswords();
            BuildCommandRegistry();
        }

        private class CommandEntry
        {
            public string Name;
            public MethodInfo Method;
            public ParameterInfo[] Parameters;
            public bool Greedy;
            public object Instance;
            public string Description;
        }

        private static readonly Dictionary<string, CommandEntry> CommandRegistry = new Dictionary<string, CommandEntry>(StringComparer.OrdinalIgnoreCase);
        private static readonly Dictionary<Type, object> ScriptInstances = new Dictionary<Type, object>();

        private static void BuildCommandRegistry()
        {
            try
            {
                CommandRegistry.Clear();
                ScriptInstances.Clear();

                foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
                {
                    if (assembly.IsDynamic) continue;

                    Type[] types;
                    try { types = assembly.GetTypes(); }
                    catch (ReflectionTypeLoadException e) { types = e.Types.Where(t => t != null).ToArray(); }
                    catch (Exception) { continue; }

                    foreach (var type in types)
                    {
                        MethodInfo[] methods;
                        try { methods = type.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance); }
                        catch (Exception) { continue; }

                        foreach (var method in methods)
                        {
                            Attribute attribute = null;
                            try { attribute = method.GetCustomAttributes(false).FirstOrDefault(a => a is Attribute && (a.GetType().Name == "CommandAttribute" || a.GetType().Name == "Command")) as Attribute; } catch (Exception) { }
                            if (attribute == null || method.IsGenericMethodDefinition) continue;

                            var parameters = method.GetParameters();
                            if (parameters.Length == 0 || !parameters[0].ParameterType.IsAssignableFrom(typeof(ExtPlayer))) continue;

                            string name = GetCommandName(attribute);
                            if (string.IsNullOrEmpty(name) || CommandRegistry.ContainsKey(name)) continue;

                            object instance = null;
                            if (!method.IsStatic)
                            {
                                if (!ScriptInstances.TryGetValue(type, out instance))
                                {
                                    try { instance = Activator.CreateInstance(type); } catch (Exception) { instance = null; }
                                    ScriptInstances[type] = instance;
                                }
                                if (instance == null) continue;
                            }

                            CommandRegistry[name] = new CommandEntry
                            {
                                Name = name,
                                Method = method,
                                Parameters = parameters,
                                Greedy = GetCommandGreedy(attribute),
                                Description = GetCommandDescription(attribute),
                                Instance = instance
                            };
                        }
                    }
                }

                Log.Write($"Admin console: loaded {CommandRegistry.Count} commands");
            }
            catch (Exception e)
            {
                Log.Write($"BuildCommandRegistry Exception: {e.ToString()}");
            }
        }

        private static string GetCommandName(Attribute attribute)
        {
            var type = attribute.GetType();
            foreach (var propertyName in new[] { "Name", "Command", "CommandName", "Commands", "Alias", "Aliases", "Text", "Value", "Key" })
            {
                var property = type.GetProperty(propertyName, BindingFlags.Public | BindingFlags.Instance);
                if (property == null) continue;

                var value = property.GetValue(attribute);
                if (value is string text && !string.IsNullOrEmpty(text)) return text;
                if (value is System.Collections.IEnumerable list)
                    foreach (var item in list)
                        if (item is string alias && !string.IsNullOrEmpty(alias)) return alias;
            }

            foreach (var fieldName in new[] { "CommandString", "Command" })
            {
                var field = type.GetField(fieldName, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                if (field != null && field.GetValue(attribute) is string fieldText && !string.IsNullOrEmpty(fieldText)) return fieldText;
            }

            return null;
        }

        private static string GetCommandDescription(Attribute attribute)
        {
            var property = attribute.GetType().GetProperty("Description", BindingFlags.Public | BindingFlags.Instance);
            return property?.GetValue(attribute) as string ?? "";
        }

        private static bool GetCommandGreedy(Attribute attribute)
        {
            var property = attribute.GetType().GetProperty("GreedyArg", BindingFlags.Public | BindingFlags.Instance);
            return property != null && property.GetValue(attribute) is bool greedy && greedy;
        }

        private static void LoadPasswords()
        {
            try
            {
                if (!File.Exists(PasswordPath)) return;
                var json = File.ReadAllText(PasswordPath);
                AdminPasswords = JsonConvert.DeserializeObject<Dictionary<string, string>>(json) ?? new Dictionary<string, string>();
            }
            catch (Exception e)
            {
                Log.Write($"LoadPasswords Exception: {e.ToString()}");
            }
        }

        private static void SavePasswords()
        {
            try
            {
                var dir = Path.GetDirectoryName(PasswordPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);
                File.WriteAllText(PasswordPath, JsonConvert.SerializeObject(AdminPasswords, Formatting.Indented));
            }
            catch (Exception e)
            {
                Log.Write($"SavePasswords Exception: {e.ToString()}");
            }
        }

        private class SpawnedVehicle
        {
            public int Id;
            public string Model;
            public string Number;
            public string Creator;
            public ExtVehicle Vehicle;
        }

        private static readonly Dictionary<int, SpawnedVehicle> AdminVehicles = new Dictionary<int, SpawnedVehicle>();
        private static int LastAdminVehicleId = 0;

        private static readonly HashSet<int> ConsoleOpen = new HashSet<int>();
        private static readonly HashSet<int> Authorized = new HashSet<int>();

        public static bool IsConsoleOpen(ExtPlayer player) => player != null && ConsoleOpen.Contains(player.Value);

        public static bool IsAuthorized(ExtPlayer player) => player != null && Authorized.Contains(player.Value);

        public static bool RequiresConsoleAuth(ExtPlayer player)
        {
            var characterData = player?.GetCharacterData();
            if (characterData == null || characterData.AdminLVL < MinAdminLevel) return false;
            return !Authorized.Contains(player.Value);
        }

        public static void PushLog(ExtPlayer player, string text, string type = "admin")
        {
            try
            {
                if (player == null || string.IsNullOrEmpty(text)) return;
                if (!IsAuthorized(player)) return;
                Trigger.ClientEvent(player, "adminConsole.log", type, CleanText(text));
            }
            catch (Exception) { }
        }

        public static string CleanChat(string text) => CleanText(text);

        private static string CleanText(string text)
        {
            if (string.IsNullOrEmpty(text)) return text;
            text = System.Text.RegularExpressions.Regex.Replace(text, @"!\{#[0-9a-fA-F]{6}\}", "");
            text = System.Text.RegularExpressions.Regex.Replace(text, @"~[a-zA-Z]~", "");
            return text;
        }

        [RemoteEvent("adminConsole.setOpen")]
        public static void OnSetOpen(ExtPlayer player, bool open)
        {
            try
            {
                if (open) ConsoleOpen.Add(player.Value);
                else ConsoleOpen.Remove(player.Value);
            }
            catch (Exception e)
            {
                Log.Write($"OnSetOpen Exception: {e.ToString()}");
            }
        }

        [ServerEvent(Event.PlayerDisconnected)]
        public void OnPlayerDisconnected(ExtPlayer player, DisconnectionType type, string reason)
        {
            try { ConsoleOpen.Remove(player.Value); Authorized.Remove(player.Value); } catch (Exception e) {}
        }

        private static bool CheckAccess(ExtPlayer player)
        {
            var characterData = player.GetCharacterData();
            return characterData != null && characterData.AdminLVL >= MinAdminLevel;
        }

        private static void Push(ExtPlayer player, string eventName, object data)
        {
            Trigger.ClientEvent(player, "adminConsole.push", eventName, JsonConvert.SerializeObject(data));
        }

        private static void SendResult(ExtPlayer player, int requestId, object result)
        {
            Trigger.ClientEvent(player, "client.adminConsole.remoteResult", requestId, JsonConvert.SerializeObject(result));
        }

        [RemoteEvent("adminConsole.auth")]
        public static void OnAuth(ExtPlayer player, string password)
        {
            try
            {
                var characterData = player.GetCharacterData();
                string entered = (password ?? "").Trim();
                bool ok = false;

                if (characterData != null && characterData.AdminLVL >= MinAdminLevel && entered.Length >= 4)
                {
                    string uuid = characterData.UUID.ToString();

                    if (AdminPasswords.TryGetValue(uuid, out string saved) && !string.IsNullOrEmpty(saved))
                        ok = saved == entered;
                    else
                    {
                        AdminPasswords[uuid] = entered;
                        SavePasswords();
                        ok = true;
                    }
                }

                Log.Write($"Admin console auth: {player.Name} lvl={characterData?.AdminLVL} enteredLength={entered.Length} ok={ok}");
                if (ok)
                {
                    Authorized.Add(player.Value);

                    var adminConfig = characterData?.ConfigData?.AdminOption;
                    if (adminConfig != null && adminConfig.ESP > 0)
                        Trigger.ClientEvent(player, "setEspState", adminConfig.ESP);
                    if (adminConfig != null && adminConfig.AGM)
                        player.SetSharedData("AGM", true);
                }
                Trigger.ClientEvent(player, "client.adminConsole.authResult", ok);
            }
            catch (Exception e)
            {
                Log.Write($"OnAuth Exception: {e.ToString()}");
            }
        }

        [Command("apass")]
        public static void CMD_adminPassword(ExtPlayer player, string oldPassword, string newPassword)
        {
            try
            {
                var characterData = player.GetCharacterData();
                if (characterData == null || characterData.AdminLVL < MinAdminLevel) return;

                if (string.IsNullOrWhiteSpace(newPassword) || newPassword.Length < 4)
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Новый пароль должен быть не короче 4 символов", 3000);
                    return;
                }

                string uuid = characterData.UUID.ToString();
                if (AdminPasswords.TryGetValue(uuid, out string saved) && !string.IsNullOrEmpty(saved) && saved != oldPassword)
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Старый пароль неверный", 3000);
                    return;
                }

                AdminPasswords[uuid] = newPassword;
                SavePasswords();
                Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, "Пароль админ-консоли обновлён", 3000);
            }
            catch (Exception e)
            {
                Log.Write($"CMD_adminPassword Exception: {e.ToString()}");
            }
        }

        [RemoteEvent("adminConsole.opened")]
        public static void OnOpened(ExtPlayer player)
        {
            try
            {
                if (!CheckAccess(player)) return;
                Log.Write($"Admin console opened by {player.Name}");
                Push(player, "client_browser_adminConsole_loadCommand", GetCommandList(player));
                Push(player, "client_browser_adminConsole_setTeleportMenu", GetTeleportMenu());
                if (player.GetCharacterData()?.AdminLVL >= 7) SendVehicleList(player);
            }
            catch (Exception e)
            {
                Log.Write($"OnOpened Exception: {e.ToString()}");
            }
        }

        [RemoteEvent("adminConsole.debugInput")]
        public static void OnDebugInput(ExtPlayer player, string message)
        {
            Log.Write($"AdminConsole input ({player.Name}): {message}");
        }

        [RemoteEvent("adminConsole.remoteCall")]
        public static void OnRemoteCall(ExtPlayer player, int requestId, string eventName, string argJson)
        {
            try
            {
                if (!CheckAccess(player))
                {
                    SendResult(player, requestId, new { error = true, errorText = "Недостаточно прав" });
                    return;
                }

                object arg = string.IsNullOrEmpty(argJson) ? null : JsonConvert.DeserializeObject(argJson);
                object result;

                Log.Write($"Admin console call: {eventName}");

                try
                {
                    result = Dispatch(player, eventName, arg);
                }
                catch (Exception e)
                {
                    Log.Write($"Dispatch({eventName}) Exception: {e.ToString()}");
                    SendResult(player, requestId, new { error = true, errorText = e.Message });
                    return;
                }

                SendResult(player, requestId, new { data = result });
            }
            catch (Exception e)
            {
                Log.Write($"OnRemoteCall Exception: {e.ToString()}");
            }
        }

        [RemoteEvent("adminConsole.triggerRemote")]
        public static void OnTriggerRemote(ExtPlayer player, string eventName, string argJson)
        {
            try
            {
                if (!CheckAccess(player)) return;
                object arg = string.IsNullOrEmpty(argJson) ? null : JsonConvert.DeserializeObject(argJson);
                Dispatch(player, eventName, arg);
            }
            catch (Exception e)
            {
                Log.Write($"OnTriggerRemote Exception: {e.ToString()}");
            }
        }

        [RemoteEvent("adminConsole.teleport")]
        public static void OnTeleport(ExtPlayer player, float x, float y, float z)
        {
            try
            {
                Log.Write($"Admin console teleport: {player.Name} -> {x}, {y}, {z}");
                if (!CheckAccess(player)) return;
                var teleportCharacterData = player.GetCharacterData();
                if (teleportCharacterData == null || teleportCharacterData.AdminLVL < FullAdminLevel) return;

                if (player.IsInVehicle)
                {
                    var vehicle = (ExtVehicle)player.Vehicle;
                    NAPI.Entity.SetEntityPosition(vehicle, new Vector3(x, y, z));
                }
                else NAPI.Entity.SetEntityPosition(player, new Vector3(x, y, z));
            }
            catch (Exception e)
            {
                Log.Write($"OnTeleport Exception: {e.ToString()}");
            }
        }

        private static object Dispatch(ExtPlayer player, string eventName, object arg)
        {
            if (eventName != null && eventName.StartsWith("server_adminConsole_vehicle_"))
            {
                var characterData = player.GetCharacterData();
                if (characterData == null || characterData.AdminLVL < 7)
                    throw new Exception("Недостаточно прав (нужен 7 уровень администрации)");
            }

            var dispatchCharacterData = player.GetCharacterData();
            if (dispatchCharacterData == null)
                throw new Exception("Недостаточно прав");
            if (dispatchCharacterData.AdminLVL < FullAdminLevel && eventName != "server_adminConsole_chat_sendText")
                throw new Exception("Недостаточно прав (нужен 5 уровень администрации)");

            switch (eventName)
            {
                case "server_adminConsole_getFactionList":
                    return GetFactionList();
                case "server_adminConsole_getPlayerData":
                    return GetPlayerData(player, arg);
                case "server_adminConsole_playerAction":
                    return PlayerAction(player, arg);
                case "server_adminConsole_command":
                    return RunCommand(player, arg);
                case "server_adminConsole_getTeleportMenu":
                    return GetTeleportMenu();
                case "server_adminConsole_teleport":
                    return TeleportTo(player, arg);
                case "server_adminConsole_chat_sendText":
                    SendAdminChat(player, arg);
                    return true;
                case "server_adminConsole_getPlayerPunishmentHistory":
                    return GetPunishmentHistory(arg);
                case "server_adminConsole_vehicle_requestList":
                    SendVehicleList(player);
                    return true;
                case "server_adminConsole_vehicle_create":
                    return CreateAdminVehicle(player, arg);
                case "server_adminConsole_vehicle_delete":
                    return DeleteAdminVehicle(player, arg);
                case "server_adminConsole_vehicle_goto":
                    return GotoAdminVehicle(player, arg);
                case "server_adminConsole_vehicle_gethere":
                    return GethereAdminVehicle(player, arg);
                case "server_reportSystem_getReportList":
                    return GetReportList();
                case "server_reportSystem_getReportData":
                    return GetReportData(player, arg);
                case "server_reportSystem_takeReport":
                    return TakeReport(player, arg);
                case "server_reportSystem_sendMessageToReport":
                    return SendReportMessage(player, arg);
                case "server_reportSystem_deleteReport":
                    return DeleteReport(player, arg);
                case "server_adminConsole_management_biz_getList":
                    return GetBizList();
                case "server_adminConsole_management_biz_getData":
                    return GetBizData(arg);
                case "server_adminConsole_management_biz_giveTo":
                    return BizGiveTo(arg);
                case "server_adminConsole_management_biz_resetDef":
                    return BizResetDef(arg);
                case "server_adminConsole_management_biz_restoreProduct":
                    return BizRestoreProduct(arg);
                case "server_adminConsole_management_biz_sellToGov":
                    return BizSellToGov(arg);
                case "server_adminConsole_management_biz_setRentTax":
                    return BizSetRentTax(arg);
                case "server_adminConsole_management_gangZone_getData":
                    return GetGangZoneData();
                case "server_adminConsole_management_gangZone_setFaction":
                    return GangZoneSetFaction(arg);
                case "server_adminConsole_management_gangZone_teleport":
                    return GangZoneTeleport(player, arg);
                case "server_adminConsole_management_whiteList_get":
                    return GetWhiteList();
                default:
                    return new { };
            }
        }

        // ------------------------------------------------------------------
        //  Factions
        // ------------------------------------------------------------------
        private static List<object> GetFactionList()
        {
            var list = new List<object>();
            foreach (var fraction in Manager.FractionNames)
            {
                if (fraction.Key == 0 || string.IsNullOrEmpty(fraction.Value))
                    continue;
                list.Add(new object[] { fraction.Key, fraction.Value });
            }
            return list;
        }

        // ------------------------------------------------------------------
        //  Players
        // ------------------------------------------------------------------
        private static ExtPlayer FindPlayer(string query)
        {
            if (string.IsNullOrEmpty(query)) return null;

            query = query.Trim();

            if (int.TryParse(query, out int id))
                return Main.GetPlayerByID(id);

            return FindPlayerByName(query);
        }

        private static ExtPlayer FindPlayerByName(string name)
        {
            if (string.IsNullOrEmpty(name)) return null;

            string query = name.Trim().Replace(" ", "_");

            foreach (var item in Main.PlayerIdToEntity.Values)
            {
                if (item == null) continue;
                string itemName = (item.Name ?? "").Trim().Replace(" ", "_");
                if (itemName.Equals(query, StringComparison.OrdinalIgnoreCase))
                    return item;
            }

            return (ExtPlayer) NAPI.Player.GetPlayerFromName(name);
        }

        private static object GetPlayerData(ExtPlayer admin, object arg)
        {
            string query = (arg?.ToString() ?? "").Trim();
            Log.Write($"getPlayerData query='{query}'");

            var target = FindPlayer(query);
            if (target == null) return GetOfflinePlayerData(query);

            var characterData = target.GetCharacterData();
            if (characterData == null) throw new Exception("Персонаж не загружен");

            var fractionData = target.GetFractionData();
            var accountData = target.GetAccountData();

            string faction = "Нет";
            if (fractionData != null && Manager.FractionNames.TryGetValue(fractionData.Id, out string fractionName))
                faction = fractionName;

            var vehicles = new List<object>();
            string family = "";
            int houseId = 0;
            int banStatus = 0;

            try
            {
                using var cmd = new MySqlCommand { CommandText = "SELECT number, model FROM vehicles WHERE holder=@name LIMIT 50" };
                cmd.Parameters.AddWithValue("@name", target.Name);
                using DataTable result = MySQL.QueryRead(cmd);
                if (result != null)
                    foreach (DataRow row in result.Rows)
                        vehicles.Add(new { number = row[0]?.ToString(), model = row[1]?.ToString() });
            }
            catch (Exception) { }

            try
            {
                using var cmd = new MySqlCommand { CommandText = "SELECT id FROM houses WHERE owner=@name LIMIT 1" };
                cmd.Parameters.AddWithValue("@name", target.Name);
                using DataTable result = MySQL.QueryRead(cmd);
                if (result != null && result.Rows.Count > 0)
                    int.TryParse(result.Rows[0][0]?.ToString(), out houseId);
            }
            catch (Exception) { }

            try
            {
                using var cmd = new MySqlCommand { CommandText = "SELECT Name FROM organizations WHERE OwnerUUID=@uuid LIMIT 1" };
                cmd.Parameters.AddWithValue("@uuid", characterData.UUID);
                using DataTable result = MySQL.QueryRead(cmd);
                if (result != null && result.Rows.Count > 0)
                    family = result.Rows[0][0]?.ToString() ?? "";
            }
            catch (Exception) { }

            try
            {
                using var cmd = new MySqlCommand { CommandText = "SELECT COUNT(*) FROM banned WHERE uuid=@uuid AND until > NOW()" };
                cmd.Parameters.AddWithValue("@uuid", characterData.UUID);
                using DataTable result = MySQL.QueryRead(cmd);
                if (result != null && result.Rows.Count > 0 && Convert.ToInt32(result.Rows[0][0]) > 0)
                    banStatus = 1;
            }
            catch (Exception) { }

            return new
            {
                gId = target.Value,
                cId = characterData.UUID,
                nick = target.Name,
                login = accountData?.Login ?? "",
                level = characterData.LVL,
                faction = faction,
                family = family,
                phone = characterData.Sim,
                cash = characterData.Money,
                bank = characterData.Bank,
                chips = 0,
                casinoAllSum = 0,
                warnCount = 3,
                warnNow = characterData.Warns,
                banStatus = banStatus,
                jailTime = characterData.DemorganTime,
                prisonTime = characterData.ArrestTime,
                houseId = houseId,
                apartmentId = 0,
                bizList = characterData.BizIDs ?? new List<int>(),
                vehicles = vehicles,
                socialClub = accountData?.SocialClub ?? ""
            };
        }

        private static object GetOfflinePlayerData(string query)
        {
            string firstname = query;
            string lastname = "";
            int underscore = query.IndexOf('_');
            if (underscore > 0)
            {
                firstname = query.Substring(0, underscore);
                lastname = query.Substring(underscore + 1);
            }

            using var cmd = new MySqlCommand { CommandText = "SELECT uuid, firstname, lastname, lvl, fraction FROM characters WHERE (CONCAT(firstname,'_',lastname)=@query OR firstname=@first OR uuid=@uuid) LIMIT 1" };
            cmd.Parameters.AddWithValue("@query", query);
            cmd.Parameters.AddWithValue("@first", firstname);
            cmd.Parameters.AddWithValue("@uuid", int.TryParse(query, out int queryId) ? queryId : -1);
            using DataTable result = MySQL.QueryRead(cmd);

            if (result == null || result.Rows.Count == 0)
                throw new Exception($"Игрок не найден: {query}");

            var row = result.Rows[0];
            int uuid = Convert.ToInt32(row[0]);
            string nick = $"{row[1]}_{row[2]}".TrimEnd('_');
            int level = row[3] == DBNull.Value ? 0 : Convert.ToInt32(row[3]);
            int fractionId = row[4] == DBNull.Value ? 0 : Convert.ToInt32(row[4]);
            string faction = fractionId > 0 && Manager.FractionNames.TryGetValue(fractionId, out var fractionName) ? fractionName : "Нет";

            var vehicles = new List<object>();
            try
            {
                using var vcmd = new MySqlCommand { CommandText = "SELECT number, model FROM vehicles WHERE holder=@name LIMIT 50" };
                vcmd.Parameters.AddWithValue("@name", nick);
                using DataTable vres = MySQL.QueryRead(vcmd);
                if (vres != null)
                    foreach (DataRow vrow in vres.Rows)
                        vehicles.Add(new { number = vrow[0]?.ToString(), model = vrow[1]?.ToString() });
            }
            catch (Exception) { }

            int houseId = 0;
            try
            {
                using var hcmd = new MySqlCommand { CommandText = "SELECT id FROM houses WHERE owner=@name LIMIT 1" };
                hcmd.Parameters.AddWithValue("@name", nick);
                using DataTable hres = MySQL.QueryRead(hcmd);
                if (hres != null && hres.Rows.Count > 0)
                    int.TryParse(hres.Rows[0][0]?.ToString(), out houseId);
            }
            catch (Exception) { }

            int banStatus = 0;
            try
            {
                using var bcmd = new MySqlCommand { CommandText = "SELECT COUNT(*) FROM banned WHERE uuid=@uuid AND until > NOW()" };
                bcmd.Parameters.AddWithValue("@uuid", uuid);
                using DataTable bres = MySQL.QueryRead(bcmd);
                if (bres != null && bres.Rows.Count > 0 && Convert.ToInt32(bres.Rows[0][0]) > 0)
                    banStatus = 1;
            }
            catch (Exception) { }

            return new
            {
                gId = -1,
                cId = uuid,
                nick,
                login = "",
                level,
                faction = faction,
                family = "",
                phone = 0,
                cash = 0,
                bank = 0,
                chips = 0,
                casinoAllSum = 0,
                warnCount = 3,
                warnNow = 0,
                banStatus,
                jailTime = 0,
                prisonTime = 0,
                houseId,
                apartmentId = 0,
                bizList = new List<int>(),
                vehicles,
                socialClub = ""
            };
        }

        private static int GetCharacterUuidByName(string name)
        {
            try
            {
                string firstname = name;
                int underscore = name.IndexOf('_');
                if (underscore > 0) firstname = name.Substring(0, underscore);

                using var cmd = new MySqlCommand { CommandText = "SELECT uuid FROM characters WHERE (CONCAT(firstname,'_',lastname)=@name OR firstname=@first) LIMIT 1" };
                cmd.Parameters.AddWithValue("@name", name);
                cmd.Parameters.AddWithValue("@first", firstname);
                using DataTable result = MySQL.QueryRead(cmd);
                if (result != null && result.Rows.Count > 0) return Convert.ToInt32(result.Rows[0][0]);
            }
            catch (Exception) { }
            return -1;
        }

        private static object GetPunishmentHistory(object arg)
        {
            var records = new List<object>();
            int uuid = Convert.ToInt32(arg);
            if (uuid <= 0) return records;

            using (var cmd = new MySqlCommand { CommandText = "SELECT time, until, ishard, reason, byadmin FROM banned WHERE uuid=@uuid ORDER BY time DESC LIMIT 50" })
            {
                cmd.Parameters.AddWithValue("@uuid", uuid);
                using DataTable result = MySQL.QueryRead(cmd);

                if (result != null)
                    foreach (DataRow row in result.Rows)
                        records.Add($"[{Convert.ToDateTime(row[0]):dd.MM.yyyy HH:mm:ss}] {(Convert.ToInt32(row[2]) == 1 ? "HARD BAN" : "BAN")} до {Convert.ToDateTime(row[1]):dd.MM.yyyy HH:mm:ss} - {row[3]} ({row[4]})");
            }

            ExtPlayer onlineTarget = Main.GetPlayerByUUID(uuid);
            var onlineCharacterData = onlineTarget?.GetCharacterData();

            if (onlineCharacterData != null)
            {
                AppendWarnAndDemorgan(records, onlineCharacterData.WarnInfo, onlineCharacterData.DemorganInfo, onlineCharacterData.DemorganTime);
            }
            else
            {
                using (var cmd = new MySqlCommand { CommandText = "SELECT warninfo, demorganinfo FROM characters WHERE uuid=@uuid LIMIT 1" })
                {
                    cmd.Parameters.AddWithValue("@uuid", uuid);
                    using DataTable result = MySQL.QueryRead(cmd);

                    if (result != null && result.Rows.Count > 0)
                    {
                        var row = result.Rows[0];
                        WarnInfo warnInfo = null;
                        DemorganInfo demorganInfo = null;

                        try { if (row[0] != DBNull.Value && !string.IsNullOrEmpty(row[0].ToString())) warnInfo = JsonConvert.DeserializeObject<WarnInfo>(row[0].ToString()); } catch (Exception) { }
                        try { if (row[1] != DBNull.Value && !string.IsNullOrEmpty(row[1].ToString())) demorganInfo = JsonConvert.DeserializeObject<DemorganInfo>(row[1].ToString()); } catch (Exception) { }

                        AppendWarnAndDemorgan(records, warnInfo, demorganInfo);
                    }
                }
            }

            return records;
        }

        private static string FormatMinutes(int minutes)
        {
            if (minutes <= 0) return "0 мин";
            if (minutes < 60) return $"{minutes} мин";
            return $"{minutes / 60} ч {minutes % 60} мин";
        }

        private static void AppendWarnAndDemorgan(List<object> records, WarnInfo warnInfo, DemorganInfo demorganInfo, int remainingSeconds = 0)
        {
            try
            {
                if (warnInfo?.Admin != null && warnInfo.Reason != null)
                    for (int i = 0; i < Math.Min(warnInfo.Admin.Length, warnInfo.Reason.Length); i++)
                    {
                        string adminName = warnInfo.Admin[i] ?? "-1";
                        string reason = warnInfo.Reason[i] ?? "-1";
                        if (adminName == "-1" && reason == "-1") continue;
                        string date = warnInfo.Date != null && i < warnInfo.Date.Length ? warnInfo.Date[i] : "-1";
                        if (string.IsNullOrEmpty(date) || date == "-1") date = "дата неизвестна";
                        records.Add($"[WARN] {date} - {reason} ({adminName})");
                    }
            }
            catch (Exception) { }

            try
            {
                if (demorganInfo != null)
                {
                    string adminName = demorganInfo.Admin ?? "-1";
                    string reason = demorganInfo.Reason ?? "-1";
                    if (adminName == "-1" && reason == "-1") return;
                    string date = demorganInfo.Date ?? "-1";
                    if (string.IsNullOrEmpty(date) || date == "-1") date = "дата неизвестна";

                    string timeText = "";
                    if (int.TryParse(demorganInfo.Time, out int assigned) && assigned > 0)
                        timeText = $" | срок: {FormatMinutes(assigned)}";
                    else if (remainingSeconds > 0)
                        timeText = $" | осталось: {FormatMinutes(remainingSeconds / 60)}";

                    records.Add($"[ДЕМОРГАН] {date} - {reason} ({adminName}){timeText}");
                }
            }
            catch (Exception) { }
        }

        // ------------------------------------------------------------------
        //  Команды-алиасы для админ-консоли
        // ------------------------------------------------------------------
        [Command("gotoup")]
        public static void CMD_AdminConsoleGoToUp(ExtPlayer player, int id)
        {
            try { Commands.CMD_teleport(player, id); }
            catch (Exception e) { Log.Write($"gotoup Exception: {e.ToString()}"); }
        }

        [Command("gethere")]
        public static void CMD_AdminConsoleGetHere(ExtPlayer player, int id)
        {
            try { Commands.CMD_teleportToMe(player, id); }
            catch (Exception e) { Log.Write($"gethere Exception: {e.ToString()}"); }
        }

        [Command("dimension_sync")]
        public static void CMD_AdminConsoleDimensionSync(ExtPlayer player, int id)
        {
            try
            {
                var target = Main.GetPlayerByID(id);
                if (target == null)
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Игрок не найден", 3000);
                    return;
                }
                Trigger.Dimension(player, target.Dimension);
                Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, $"Измерение синхронизировано с {target.Name} ({target.Dimension})", 3000);
            }
            catch (Exception e) { Log.Write($"dimension_sync Exception: {e.ToString()}"); }
        }

        private static readonly Dictionary<int, string> JobNames = new Dictionary<int, string>()
        {
            { 1, "Электрик" },
            { 2, "Почтальон" },
            { 3, "Таксист" },
            { 4, "Водитель автобуса" },
            { 5, "Газонокосильщик" },
            { 6, "Дальнобойщик" },
            { 7, "Инкассатор" },
            { 8, "Автомеханик" }
        };

        [Command("players_find_jobs")]
        public static object CMD_AdminConsolePlayersFindJobs(ExtPlayer player)
        {
            var rows = new List<object>();
            try
            {
                if (!LastReportByAdmin.TryGetValue(player.Value, out int reportId) || ReportSys.Reports == null || !ReportSys.Reports.ContainsKey(reportId))
                {
                    rows.Add(new object[] { "Инфо", "Сначала открой репорт" });
                    return rows;
                }

                string author = ReportSys.Reports[reportId].Author;
                ExtPlayer target = FindPlayerByName(author);

                if (target != null && target.IsCharacterData())
                {
                    var characterData = target.GetCharacterData();
                    if (characterData == null)
                    {
                        rows.Add(new object[] { "Инфо", "Персонаж не загружен" });
                        return rows;
                    }

                    rows.Add(new object[] { "Игрок", $"{target.Name} ({target.SID})" });
                    rows.Add(new object[] { "Работа", JobNames.TryGetValue(characterData.WorkID, out string jobName) ? jobName : "Безработный" });

                    var fractionData = target.GetFractionData();
                    var memberData = target.GetFractionMemberData();

                    if (fractionData != null && memberData != null)
                    {
                        string fractionName = Manager.FractionNames.TryGetValue(fractionData.Id, out var name) ? name : $"Фракция {fractionData.Id}";
                        rows.Add(new object[] { "Фракция", fractionName });
                        rows.Add(new object[] { "Ранг", $"{Manager.GetFractionRankName(fractionData.Id, memberData.Rank)} ({memberData.Rank})" });
                    }
                    else rows.Add(new object[] { "Фракция", "Нет" });

                    return rows;
                }

                // игрок офлайн - смотрим базу
                string firstname = author;
                int underscore = author.IndexOf('_');
                if (underscore > 0) firstname = author.Substring(0, underscore);

                using var cmd = new MySqlCommand { CommandText = "SELECT uuid, firstname, lastname, work, fraction FROM characters WHERE (CONCAT(firstname,'_',lastname)=@name OR firstname=@first) LIMIT 1" };
                cmd.Parameters.AddWithValue("@name", author);
                cmd.Parameters.AddWithValue("@first", firstname);
                using DataTable result = MySQL.QueryRead(cmd);

                if (result == null || result.Rows.Count == 0)
                {
                    rows.Add(new object[] { "Инфо", $"Игрок {author} не найден в базе" });
                    return rows;
                }

                var row = result.Rows[0];
                int uuid = Convert.ToInt32(row[0]);
                string nick = $"{row[1]}_{row[2]}".TrimEnd('_');
                int work = row[3] == DBNull.Value ? 0 : Convert.ToInt32(row[3]);
                int fractionId = row[4] == DBNull.Value ? 0 : Convert.ToInt32(row[4]);

                rows.Add(new object[] { "Игрок", $"{nick} ({uuid}) - офлайн" });
                rows.Add(new object[] { "Работа", JobNames.TryGetValue(work, out string offlineJob) ? offlineJob : "Безработный" });

                if (fractionId > 0 && Manager.FractionNames.TryGetValue(fractionId, out var offlineFractionName))
                {
                    rows.Add(new object[] { "Фракция", offlineFractionName });

                    using var rankCmd = new MySqlCommand { CommandText = "SELECT rank FROM fracranks WHERE uuid=@uuid LIMIT 1" };
                    rankCmd.Parameters.AddWithValue("@uuid", uuid);
                    using DataTable rankResult = MySQL.QueryRead(rankCmd);

                    if (rankResult != null && rankResult.Rows.Count > 0)
                    {
                        int rank = Convert.ToInt32(rankResult.Rows[0][0]);
                        rows.Add(new object[] { "Ранг", $"{Manager.GetFractionRankName(fractionId, rank)} ({rank})" });
                    }
                }
                else rows.Add(new object[] { "Фракция", "Нет" });
            }
            catch (Exception e) { Log.Write($"players_find_jobs Exception: {e.ToString()}"); }
            return rows;
        }

        [Command("set_gps")]
        public static void CMD_AdminConsoleSetGps(ExtPlayer player, int id, float x, float y, float z)
        {
            try
            {
                var target = Main.GetPlayerByID(id);
                if (target == null)
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Игрок не найден", 3000);
                    return;
                }
                Trigger.ClientEvent(target, "createWaypoint", x, y);
                Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, $"GPS установлен игроку {target.Name}", 3000);
            }
            catch (Exception e) { Log.Write($"set_gps Exception: {e.ToString()}"); }
        }

        [Command("re", GreedyArg = true)]
        public static void CMD_AdminConsoleReportReply(ExtPlayer player, string message = "")
        {
            try
            {
                if (!LastReportByAdmin.TryGetValue(player.Value, out int reportId))
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Сначала открой репорт", 3000);
                    return;
                }
                if (ReportSys.Reports == null || !ReportSys.Reports.ContainsKey(reportId))
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Репорт уже закрыт", 3000);
                    return;
                }
                var report = ReportSys.Reports[reportId];
                ExtPlayer target = FindPlayerByName(report.Author);
                if (target == null || !target.IsCharacterData())
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Игрок не в сети", 3000);
                    return;
                }
                Commands.CMD_spectateMode(player, target.SID);
            }
            catch (Exception e) { Log.Write($"re Exception: {e.ToString()}"); }
        }

        [Command("house_sell")]
        public static void CMD_AdminConsoleHouseSell(ExtPlayer player, int id, int ownerId)
        {
            try { Houses.HouseManager.CMD_RemoveHouse(player, id); }
            catch (Exception e) { Log.Write($"house_sell Exception: {e.ToString()}"); }
        }

        [Command("vehicle_sell")]
        public static void CMD_AdminConsoleVehicleSell(ExtPlayer player, int id)
        {
            try { Commands.CMD_deleteVehByID(player, id); }
            catch (Exception e) { Log.Write($"vehicle_sell Exception: {e.ToString()}"); }
        }

        [Command("clear_account")]
        public static void CMD_AdminConsoleClearAccount(ExtPlayer player, int id)
        {
            Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Очистка аккаунта отключена в этой сборке", 4000);
        }

        // ------------------------------------------------------------------
        //  Businesses
        // ------------------------------------------------------------------
        private static object GetBizList()
        {
            var list = new List<object>();

            if (BusinessManager.BizList != null)
                foreach (var biz in BusinessManager.BizList.Values.OrderBy(b => b.ID))
                    list.Add(new { id = biz.ID, name = $"{biz.ID} - {biz.Address}" });

            var mafia = new List<object>();
            foreach (var fraction in Manager.FractionTypes)
                if (fraction.Value == FractionsType.Mafia && Manager.FractionNames.TryGetValue(fraction.Key, out var mafiaName))
                    mafia.Add(new { id = fraction.Key, name = mafiaName });

            return new { list, mafia };
        }

        private static object GetBizData(object arg)
        {
            int id = Convert.ToInt32(arg);
            if (BusinessManager.BizList == null || !BusinessManager.BizList.TryGetValue(id, out Business biz))
                throw new Exception("Бизнес не найден");

            int productCount = biz.Products?.Sum(p => p.Lefts) ?? 0;
            int productMaxCount = 0;

            if (biz.Products != null)
                foreach (var product in biz.Products)
                    if (BusinessManager.BusProductsData.TryGetValue(product.Name, out BusinessManager.BusProductData info) && info.MaxCount > 0)
                        productMaxCount += info.MaxCount;

            if (productMaxCount <= 0) productMaxCount = productCount;

            string defensive = "Нет";
            if (biz.Mafia > 0 && Manager.FractionNames.TryGetValue(biz.Mafia, out var mafiaName))
                defensive = mafiaName;

            return new
            {
                id = biz.ID,
                name = $"{biz.ID} - {biz.Address}",
                owner = biz.Owner,
                type = biz.Type,
                productCount,
                productMaxCount,
                profit = biz.Pribil,
                costs = biz.Zatratq,
                rentPrice = biz.SellPrice,
                tax = biz.Tax,
                defensive
            };
        }

        private static void UpdateBusinessColumn(int id, string column, object value)
        {
            using var cmd = new MySqlCommand { CommandText = $"UPDATE businesses SET `{column}`=@value WHERE id=@id" };
            cmd.Parameters.AddWithValue("@value", value);
            cmd.Parameters.AddWithValue("@id", id);
            MySQL.Query(cmd);
        }

        private static Business GetBusinessOrThrow(object arg)
        {
            int id = Convert.ToInt32(arg);
            if (BusinessManager.BizList == null || !BusinessManager.BizList.TryGetValue(id, out Business biz))
                throw new Exception("Бизнес не найден");
            return biz;
        }

        private static object BizGiveTo(object arg)
        {
            var data = arg as JObject;
            if (data == null) throw new Exception("Неверные данные");

            int id = data["id"]?.ToObject<int>() ?? 0;
            int faction = data["faction"]?.ToObject<int>() ?? 0;

            var biz = GetBusinessOrThrow(id);
            biz.Mafia = faction;
            UpdateBusinessColumn(id, "mafia", faction);
            return true;
        }

        private static object BizResetDef(object arg)
        {
            var data = arg as JObject;
            int id = data?["id"]?.ToObject<int>() ?? Convert.ToInt32(arg);

            var biz = GetBusinessOrThrow(id);
            biz.Mafia = 0;
            UpdateBusinessColumn(id, "mafia", 0);
            return true;
        }

        private static object BizRestoreProduct(object arg)
        {
            var biz = GetBusinessOrThrow(arg);
            if (biz.Products != null)
                foreach (var product in biz.Products)
                    if (BusinessManager.BusProductsData.TryGetValue(product.Name, out BusinessManager.BusProductData info) && info.MaxCount > 0)
                        product.Lefts = info.MaxCount;
            return true;
        }

        private static object BizSellToGov(object arg)
        {
            var biz = GetBusinessOrThrow(arg);
            biz.Owner = "Государство";
            biz.Mafia = 0;
            UpdateBusinessColumn(biz.ID, "owner", "Государство");
            UpdateBusinessColumn(biz.ID, "mafia", 0);
            return true;
        }

        private static object BizSetRentTax(object arg)
        {
            var list = arg as JArray;
            if (list == null || list.Count < 3) throw new Exception("Неверные данные");

            int id = list[0].ToObject<int>();
            int rentPrice = list[1].ToObject<int>();
            double tax = list[2].ToObject<double>();

            var biz = GetBusinessOrThrow(id);
            biz.SellPrice = rentPrice;
            biz.Tax = tax;
            UpdateBusinessColumn(id, "sellprice", rentPrice);
            UpdateBusinessColumn(id, "tax", tax);
            return true;
        }

        // ------------------------------------------------------------------
        //  Gang zones
        // ------------------------------------------------------------------
        private static object GetGangZoneData()
        {
            var list = new List<object>();

            foreach (var region in GangsCapture.GangPoints.Values.OrderBy(r => r.ID))
            {
                var position = GangsCapture.gangZones[region.ID];
                string owner = region.GangOwner > 0 && Manager.FractionNames.TryGetValue(region.GangOwner, out var ownerName) ? ownerName : "Нет";
                list.Add(new { id = region.ID, owner, position = new { x = position.X, y = position.Y, z = position.Z }, range = 100, rot = 0 });
            }

            var gangs = new List<object>();
            foreach (var fraction in Manager.FractionTypes)
                if ((fraction.Value == FractionsType.Gangs || fraction.Value == FractionsType.Mafia) && Manager.FractionNames.TryGetValue(fraction.Key, out var gangName))
                    gangs.Add(new { id = fraction.Key, name = gangName });

            return new { list, gangs };
        }

        private static object GangZoneSetFaction(object arg)
        {
            var data = arg as JObject;
            if (data == null) throw new Exception("Неверные данные");

            int id = data["id"]?.ToObject<int>() ?? 0;
            int faction = data["faction"]?.ToObject<int>() ?? 0;

            if (!GangsCapture.GangPoints.ContainsKey(id)) throw new Exception("Зона не найдена");
            GangsCapture.GangPoints[id].GangOwner = faction;

            using var cmd = new MySqlCommand { CommandText = "UPDATE gangspoints SET gangid=@faction WHERE id=@id" };
            cmd.Parameters.AddWithValue("@faction", faction);
            cmd.Parameters.AddWithValue("@id", id);
            MySQL.Query(cmd);
            return true;
        }

        private static object GangZoneTeleport(ExtPlayer player, object arg)
        {
            int id = Convert.ToInt32(arg);
            if (id < 0 || id >= GangsCapture.gangZones.Length) throw new Exception("Зона не найдена");

            var position = GangsCapture.gangZones[id];
            NAPI.Entity.SetEntityPosition(player, new Vector3(position.X, position.Y, position.Z + 1));
            return true;
        }

        private static object GetWhiteList()
        {
            return string.Join("\n", WhiteList.Logins);
        }

        private static object PlayerAction(ExtPlayer admin, object arg)
        {
            var data = arg as JObject;
            if (data == null) throw new Exception("Неверные данные");

            string action = data["name"]?.ToString() ?? "";
            string targetRaw = data["player"]?.ToString() ?? "";
            var parameters = data["params"] as JArray ?? new JArray();

            var target = FindPlayer(targetRaw);
            if (target == null) throw new Exception("Игрок не найден");

            string reason = parameters.Count > 0 ? parameters[parameters.Count - 1]?.ToString() ?? "" : "";
            int time = 0;
            if (parameters.Count > 1 && int.TryParse(parameters[0]?.ToString(), out int parsedTime))
                time = parsedTime;

            switch (action)
            {
                case "goto":
                case "gotoup": Commands.CMD_teleport(admin, target.SID); return true;
                case "gethere": Commands.CMD_teleportToMe(admin, target.SID); return true;
                case "sp": Commands.CMD_spectateMode(admin, target.SID); return true;
                case "slap": Commands.CMD_slapPlayer(admin, target.SID); return true;
                case "re": Commands.CMD_revive(admin, target.SID); return true;
                case "kill": Commands.CMD_kill(admin, target.SID); return true;
                case "heal": target.Health = 100; return true;
                case "unmute": Commands.CMD_muteTarget(admin, target.SID); return true;
                case "unjail": Commands.CMD_releaseTargetFromDemorgan(admin, target.SID); return true;
                case "unwarn": Commands.CMD_unwarn(admin, target.SID); return true;
                case "unban": Commands.CMD_unbanTarget(admin, target.Name); return true;
                case "mute": Commands.CMD_muteTarget(admin, target.SID, time, reason); return true;
                case "jail":
                case "prison": Commands.CMD_sendTargetToDemorgan(admin, target.SID, time, reason); return true;
                case "kick": Commands.CMD_kick(admin, target.SID, reason); return true;
                case "warn": Commands.CMD_warnTarget(admin, target.SID, reason); return true;
                case "ban": Commands.CMD_banTarget(admin, target.SID, time > 0 ? time : 3, reason); return true;
                case "sban": Commands.CMD_sbanTarget(admin, target.SID, time > 0 ? time : 3, reason); return true;
                case "iban": Commands.CMD_banTarget(admin, target.SID, 0, reason); return true;
                default: throw new Exception($"Действие {action} не поддерживается");
            }
        }

        // ------------------------------------------------------------------
        //  Commands
        // ------------------------------------------------------------------
        private static object RunCommand(ExtPlayer admin, object arg)
        {
            var data = arg as JArray;
            if (data == null || data.Count == 0) throw new Exception("Неверная команда");

            string command = (data[0]?.ToString() ?? "").TrimStart('/');
            var args = new List<string>();

            if (data.Count > 1 && data[1] is JArray list)
                foreach (var item in list)
                    args.Add(item?.ToString() ?? "");

            if (!CommandRegistry.TryGetValue(command, out CommandEntry entry))
                throw new Exception($"Команда {command} не найдена");

            var parameters = entry.Parameters;
            var values = new object[parameters.Length];
            values[0] = admin;

            int argIndex = 0;
            for (int i = 1; i < parameters.Length; i++)
            {
                var parameter = parameters[i];
                string raw = null;

                if (entry.Greedy && i == parameters.Length - 1 && parameter.ParameterType == typeof(string))
                {
                    raw = string.Join(" ", args.Skip(argIndex));
                    argIndex = args.Count;
                }
                else if (argIndex < args.Count)
                    raw = args[argIndex++];

                if (raw == null)
                {
                    if (parameter.HasDefaultValue)
                    {
                        values[i] = parameter.DefaultValue;
                        continue;
                    }
                    throw new Exception($"Не хватает параметра {parameter.Name}");
                }

                values[i] = ConvertCommandArg(raw, parameter.ParameterType);
            }

            try
            {
                var invokeResult = entry.Method.Invoke(entry.Instance, values);
                return invokeResult ?? (object) true;
            }
            catch (TargetInvocationException e) when (e.InnerException != null)
            {
                throw e.InnerException;
            }
        }

        private static object ConvertCommandArg(string raw, Type type)
        {
            if (type == typeof(string)) return raw;
            if (type == typeof(bool)) return raw == "1" || raw.Equals("true", StringComparison.OrdinalIgnoreCase);
            if (type == typeof(float)) return float.Parse(raw.Replace(',', '.'), CultureInfo.InvariantCulture);
            if (type == typeof(double)) return double.Parse(raw.Replace(',', '.'), CultureInfo.InvariantCulture);
            return Convert.ChangeType(raw, type, CultureInfo.InvariantCulture);
        }

        private static void SendAdminChat(ExtPlayer player, object arg)
        {
            string message = arg?.ToString() ?? "";
            if (string.IsNullOrEmpty(message)) return;
            Admin.adminChat(player, message);
        }

        // ------------------------------------------------------------------
        //  Reports
        // ------------------------------------------------------------------
        private static List<object> GetReportList()
        {
            var rows = new List<object>();
            if (ReportSys.Reports == null) return rows;

            foreach (var report in ReportSys.Reports.Values.ToList())
            {
                var author = FindPlayerByName(report.Author);
                rows.Add(new object[] { report.ID, author?.Value ?? -1, report.Status, false, false, report.BlockedBy ?? "" });
            }
            Log.Write($"report list: {rows.Count}");
            return rows;
        }

        private static object GetReportData(ExtPlayer admin, object arg)
        {
            int id = Convert.ToInt32(arg);
            if (ReportSys.Reports == null || !ReportSys.Reports.ContainsKey(id))
                throw new Exception("Репорт не найден");

            LastReportByAdmin[admin.Value] = id;

            var report = ReportSys.Reports[id];
            var author = FindPlayerByName(report.Author);

            int authorUuid = -1;
            if (author != null && author.IsCharacterData())
            {
                var authorData = author.GetCharacterData();
                if (authorData != null) authorUuid = authorData.UUID;
            }
            else authorUuid = GetCharacterUuidByName(report.Author);

            var messages = new List<object[]>
            {
                new object[] { report.Author, report.Question }
            };

            if (!string.IsNullOrEmpty(report.Response))
                messages.Add(new object[] { "Администратор", report.Response });

            return new object[] { report.ID, authorUuid, report.Status, false, false, messages };
        }

        private static readonly Dictionary<int, int> LastReportByAdmin = new Dictionary<int, int>();

        private static object TakeReport(ExtPlayer admin, object arg)
        {
            int id = Convert.ToInt32(arg);
            ReportSys.ReportTake(admin, id);
            LastReportByAdmin[admin.Value] = id;
            return true;
        }

        private static object SendReportMessage(ExtPlayer admin, object arg)
        {
            var data = arg as JObject;
            if (data == null) throw new Exception("Неверные данные");

            int id = data["id"]?.ToObject<int>() ?? 0;
            string message = data["message"]?.ToString() ?? "";

            ReportSys.ReportSend(admin, id, message);
            return true;
        }

        private static object DeleteReport(ExtPlayer admin, object arg)
        {
            int id = Convert.ToInt32(arg);
            ReportSys.Remove(id, admin, true);
            return true;
        }

        // ------------------------------------------------------------------
        //  Admin vehicles
        // ------------------------------------------------------------------
        private static void SendVehicleList(ExtPlayer admin)
        {
            foreach (var key in AdminVehicles.Where(v => v.Value.Vehicle == null || !v.Value.Vehicle.Exists).Select(v => v.Key).ToList())
                AdminVehicles.Remove(key);

            var list = AdminVehicles.Values.Select(v => new
            {
                id = v.Id,
                model = v.Model,
                number = v.Number,
                creator = v.Creator
            }).ToList();

            Push(admin, "client_browser_adminConsole_loadVehicleList", list);
        }

        private static object CreateAdminVehicle(ExtPlayer admin, object arg)
        {
            var data = arg as JObject;
            if (data == null) throw new Exception("Неверные данные");

            string model = data["model"]?.ToString() ?? "";
            string number = data["number"]?.ToString() ?? "ADMIN";
            bool put = data["put"]?.ToObject<bool>() ?? false;

            var vehHash = (uint) NAPI.Util.VehicleNameToModel(model);
            if (vehHash == 0) vehHash = NAPI.Util.GetHashKey(model);
            if (vehHash == 0) throw new Exception("Модель не найдена");

            var vehicle = VehicleStreaming.CreateVehicle(vehHash, admin.Position, admin.Rotation.Z, 0, 0, numberPlate: number, acc: VehicleAccess.Admin, by: admin.Name, petrol: 9999, engine: true);
            Trigger.Dimension(vehicle, admin.Dimension);

            var info = new SpawnedVehicle
            {
                Id = ++LastAdminVehicleId,
                Model = model,
                Number = number,
                Creator = admin.Name,
                Vehicle = vehicle
            };
            AdminVehicles[info.Id] = info;

            Push(admin, "client_browser_adminConsole_newAdminVehicle", new { id = info.Id, model = info.Model, number = info.Number, creator = info.Creator });

            if (put)
                NAPI.Player.SetPlayerIntoVehicle(admin, vehicle, -1);

            return true;
        }

        private static SpawnedVehicle GetAdminVehicle(object arg)
        {
            int id = Convert.ToInt32(arg);
            if (!AdminVehicles.ContainsKey(id)) throw new Exception("Машина не найдена");
            return AdminVehicles[id];
        }

        private static object DeleteAdminVehicle(ExtPlayer admin, object arg)
        {
            var info = GetAdminVehicle(arg);
            if (info.Vehicle != null && info.Vehicle.Exists) info.Vehicle.Delete();
            AdminVehicles.Remove(info.Id);
            return true;
        }

        private static object GotoAdminVehicle(ExtPlayer admin, object arg)
        {
            var info = GetAdminVehicle(arg);
            if (info.Vehicle == null || !info.Vehicle.Exists) throw new Exception("Машина не найдена");
            NAPI.Entity.SetEntityPosition(admin, info.Vehicle.Position);
            return true;
        }

        private static object GethereAdminVehicle(ExtPlayer admin, object arg)
        {
            var info = GetAdminVehicle(arg);
            if (info.Vehicle == null || !info.Vehicle.Exists) throw new Exception("Машина не найдена");
            NAPI.Entity.SetEntityPosition(info.Vehicle, admin.Position);
            return true;
        }

        // ------------------------------------------------------------------
        //  Static menus
        // ------------------------------------------------------------------
        private static List<object> GetCommandList(ExtPlayer player)
        {
            var list = new List<object>();

            foreach (var entry in CommandRegistry.Values.OrderBy(c => c.Name))
            {
                try
                {
                    if (!CommandsAccess.HasAccess(player, entry.Name))
                        continue;
                }
                catch (Exception) { continue; }

                var row = new List<object> { entry.Name, entry.Description };
                bool valid = true;

                for (int i = 1; i < entry.Parameters.Length; i++)
                {
                    var parameter = entry.Parameters[i];
                    var type = parameter.ParameterType;

                    if (type == typeof(int) || type == typeof(uint) || type == typeof(short) || type == typeof(ushort) || type == typeof(byte) || type == typeof(bool))
                        row.Add("i");
                    else if (type == typeof(float) || type == typeof(double))
                        row.Add("f");
                    else if (type == typeof(string))
                        row.Add(entry.Greedy && i == entry.Parameters.Length - 1 ? "S" : "s");
                    else
                    {
                        valid = false;
                        break;
                    }
                }

                if (valid) list.Add(row.ToArray());
            }

            return list;
        }

        private static bool TeleportTo(ExtPlayer player, object arg)
        {
            try
            {
                var coords = new List<double>();
                if (arg is JArray array)
                {
                    foreach (var item in array)
                        coords.Add(item.Value<double>());
                }
                else if (arg is JObject obj)
                {
                    coords.Add(obj.Value<double>("x"));
                    coords.Add(obj.Value<double>("y"));
                    coords.Add(obj.Value<double>("z"));
                }
                else if (arg is string text)
                {
                    foreach (var part in text.Split(','))
                        if (double.TryParse(part.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var value))
                            coords.Add(value);
                }

                if (coords.Count < 3) return false;

                var position = new Vector3((float)coords[0], (float)coords[1], (float)coords[2]);
                Log.Write($"Admin console teleport: {player.Name} -> {position}");

                if (player.IsInVehicle)
                {
                    var vehicle = (ExtVehicle)player.Vehicle;
                    NAPI.Entity.SetEntityPosition(vehicle, position);
                }
                else NAPI.Entity.SetEntityPosition(player, position);

                return true;
            }
            catch (Exception e)
            {
                Log.Write($"TeleportTo Exception: {e.ToString()}");
                return false;
            }
        }

        private static List<object> GetTeleportMenu()
        {
            var menu = new List<object>();

            var factions = new List<object>();
            foreach (var spawn in Manager.FractionSpawns)
            {
                if (!Manager.FractionNames.TryGetValue(spawn.Key, out var name) || string.IsNullOrEmpty(name))
                    continue;
                factions.Add(new object[] { name, new[] { spawn.Value.X, spawn.Value.Y, spawn.Value.Z } });
            }
            if (factions.Count > 0) menu.Add(new object[] { "Фракции", factions });

            menu.Add(new object[]
            {
                "Государственные", new List<object>
                {
                    new object[] { "Мэрия", new[] { -544.0, -204.0, 38.2 } },
                    new object[] { "LSPD", new[] { 425.1, -979.5, 30.7 } },
                    new object[] { "FIB", new[] { 105.0, -745.0, 45.0 } },
                    new object[] { "Больница", new[] { 298.6, -584.6, 43.3 } },
                    new object[] { "Суд", new[] { 243.4, -1073.7, 29.0 } }
                }
            });
            menu.Add(new object[]
            {
                "Армия", new List<object>
                {
                    new object[] { "Форт Занкудо", new[] { -2453.79, 3289.13, 34.08 } },
                    new object[] { "Парковка армии", new[] { -2400.56, 3305.91, 32.83 } },
                    new object[] { "Аэродром", new[] { -2118.7, 3284.11, 33.58 } }
                }
            });
            menu.Add(new object[]
            {
                "Города", new List<object>
                {
                    new object[] { "Лос-Сантос", new[] { 215.0, -810.0, 30.7 } },
                    new object[] { "Сэнди-Шорс", new[] { 1840.0, 3690.0, 34.0 } },
                    new object[] { "Палето-Бэй", new[] { -240.0, 6330.0, 32.0 } }
                }
            });

            return menu;
        }
    }
}
