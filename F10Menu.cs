using System;
using System.Collections.Generic;
using GTANetworkAPI;
using NeptuneEvo.Accounts;
using NeptuneEvo.Character;
using NeptuneEvo.Core;
using NeptuneEvo.Handles;
using Newtonsoft.Json;
using Redage.SDK;

namespace NeptuneEvo.Fractions
{
    class F10Menu : Script
    {
        private static readonly nLog Log = new nLog("Fractions.F10Menu");

        [RemoteEvent("f10.request")]
        public static void OnF10Request(ExtPlayer player)
        {
            try
            {
                var characterData = player.GetCharacterData();
                var accountData = player.GetAccountData();
                if (characterData == null || accountData == null) return;

                var vehicles = new List<object>();
                foreach (var vehicle in VehicleManager.Vehicles.Values)
                {
                    if (vehicle == null) continue;
                    if (!string.Equals(vehicle.Holder, player.Name, StringComparison.OrdinalIgnoreCase)) continue;

                    vehicles.Add(new
                    {
                        model = vehicle.Model,
                        @class = "Гараж",
                        price = 0,
                        mileage = 0,
                        plate = vehicle.Number,
                        color = "",
                        image = ""
                    });
                }

                int vipDays = (int) Math.Max(0, (accountData.VipDate - DateTime.Now).TotalDays);

                var payload = new
                {
                    openTab = 0,
                    name = player.Name,
                    isMan = characterData.Gender,
                    accountLogin = accountData.Login,
                    accountId = characterData.UUID,
                    accountEmail = accountData.Email ?? "",
                    donatePoint = accountData.RedBucks,
                    rpPoint = 0,
                    donatePrice = 1000,
                    hasVIP = accountData.VipLvl > 0,
                    vipTime = vipDays,
                    vipLevel = accountData.VipLvl,
                    cash = characterData.Money,
                    bank = characterData.Bank,
                    bp = 0,
                    level = characterData.LVL,
                    exp = characterData.EXP,
                    satiety = 100,
                    mood = 100,
                    minutesPlayed = characterData.LastHourMin,
                    paydayMin = characterData.LastHourMin,
                    mutedFirstLevel = false,
                    mutedNews = false,
                    serverName = "Lumiera RP",
                    age = 18,
                    characterId = characterData.UUID,
                    skills = new List<object>(),
                    clubsData = new List<object>(),
                    donateBonus = new List<object> { new[] { 1000, 1.1 }, new[] { 5000, 1.2 } },
                    house = (object) null,
                    apartment = (object) null,
                    vehList = vehicles,
                    businessList = new List<object>(),
                    questList = new List<object>()
                };

                Trigger.ClientEvent(player, "f10.payload", JsonConvert.SerializeObject(payload));
            }
            catch (Exception e)
            {
                Log.Write($"OnF10Request Exception: {e.ToString()}");
            }
        }
    }
}
