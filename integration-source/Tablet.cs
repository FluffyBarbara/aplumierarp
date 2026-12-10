using System;
using System.Collections.Generic;
using System.Linq;
using GTANetworkAPI;
using NeptuneEvo.Character;
using NeptuneEvo.Fractions.Models;
using NeptuneEvo.Fractions.Player;
using NeptuneEvo.Handles;
using NeptuneEvo.Players;
using Newtonsoft.Json;
using Redage.SDK;

namespace NeptuneEvo.Fractions
{
    class Tablet : Script
    {
        private static readonly nLog Log = new nLog("Fractions.Tablet");

        private static string FormatMinutes(int minutes)
        {
            if (minutes <= 0) return "0ч. 0мин.";
            return $"{minutes / 60}ч. {minutes % 60}мин.";
        }

        [RemoteEvent("tablet.request")]
        public static void OnRequest(ExtPlayer player)
        {
            try
            {
                var characterData = player.GetCharacterData();
                if (characterData == null) return;

                var memberData = player.GetFractionMemberData();
                var fractionData = player.GetFractionData();

                var result = new Dictionary<string, object>();

                result["me"] = new
                {
                    name = player.Name,
                    uuid = characterData.UUID,
                    rankName = memberData != null && fractionData != null && fractionData.Ranks.ContainsKey(memberData.Rank)
                        ? fractionData.Ranks[memberData.Rank].Name
                        : "-"
                };

                if (fractionData == null || memberData == null)
                {
                    result["faction"] = null;
                    result["members"] = new List<object>();
                    result["ranks"] = new List<string>();
                    result["balance"] = 0;
                    result["onlineCount"] = 0;
                    result["membersTotal"] = 0;

                    Trigger.ClientEvent(player, "tablet.data", JsonConvert.SerializeObject(result));
                    return;
                }

                var members = new List<object>();
                int onlineCount = 0;
                int total = 0;

                if (Manager.AllMembers.ContainsKey(fractionData.Id))
                {
                    foreach (var member in Manager.AllMembers[fractionData.Id].OrderByDescending(m => m.Rank).ThenBy(m => m.Name))
                    {
                        total++;

                        string rankName = fractionData.Ranks.ContainsKey(member.Rank)
                            ? fractionData.Ranks[member.Rank].Name
                            : member.Rank.ToString();

                        var onlinePlayer = Main.GetPlayerByUUID(member.UUID);
                        bool online = onlinePlayer != null;
                        if (online) onlineCount++;

                        members.Add(new object[]
                        {
                            member.Name,
                            member.UUID,
                            rankName,
                            member.Rank,
                            FormatMinutes(member.Time?.TodayTime ?? 0),
                            FormatMinutes(member.Time?.MonthTime ?? 0),
                            online ? "Сейчас в игре" : "Не в сети",
                            online
                        });
                    }
                }

                result["faction"] = new
                {
                    id = fractionData.Id,
                    name = Manager.GetName(fractionData.Id)
                };
                result["members"] = members;
                result["ranks"] = fractionData.Ranks.OrderByDescending(r => r.Key).Select(r => r.Value.Name).ToList();
                result["balance"] = fractionData.Money;
                result["onlineCount"] = onlineCount;
                result["membersTotal"] = total;
                result["stock"] = new
                {
                    materials = fractionData.Materials,
                    drugs = fractionData.Drugs,
                    medKits = fractionData.MedKits
                };
                result["vehicles"] = fractionData.Vehicles.Keys.ToList();

                Trigger.ClientEvent(player, "tablet.data", JsonConvert.SerializeObject(result));
            }
            catch (Exception e)
            {
                Log.Write($"OnRequest Exception: {e.ToString()}");
            }
        }

        [RemoteEvent("tablet.action")]
        public static void OnAction(ExtPlayer player, string packet)
        {
            try
            {
                if (string.IsNullOrEmpty(packet)) return;

                var characterData = player.GetCharacterData();
                if (characterData == null) return;

                Log.Write($"tablet action: {player.Name} ({characterData.UUID}) -> {packet.Substring(0, Math.Min(160, packet.Length))}");
            }
            catch (Exception e)
            {
                Log.Write($"OnAction Exception: {e.ToString()}");
            }
        }
    }
}
