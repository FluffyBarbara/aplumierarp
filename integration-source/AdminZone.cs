using System;
using GTANetworkAPI;
using NeptuneEvo.Character;
using NeptuneEvo.Handles;
using Redage.SDK;

namespace NeptuneEvo.World
{
    class AdminZone : Script
    {
        private static readonly nLog Log = new nLog("World.AdminZone");

        private static readonly Vector3 ZoneCenter = new Vector3(-926.5f, 159.5f, 65.0f);
        private static readonly Vector3 ExitPosition = new Vector3(-936.5f, 167.6f, 66.4f);

        [ServerEvent(Event.ResourceStart)]
        public void OnResourceStart()
        {
            try
            {
                var shape = NAPI.ColShape.CreateCylinderColShape(ZoneCenter, 11.5f, 40f, 0);

                shape.OnEntityEnterColShape += (colShape, entity) =>
                {
                    try
                    {
                        var player = entity as ExtPlayer;
                        if (player == null) return;

                        var characterData = player.GetCharacterData();
                        if (characterData == null) return;

                        if (characterData.AdminLVL >= 1) return;

                        player.Position = ExitPosition;
                        Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Это закрытая административная зона.", 3000);
                    }
                    catch (Exception e)
                    {
                        Log.Write($"AdminZone Enter Exception: {e.ToString()}");
                    }
                };
            }
            catch (Exception e)
            {
                Log.Write($"AdminZone Exception: {e.ToString()}");
            }
        }
    }
}
