using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using GTANetworkAPI;
using NeptuneEvo.Character;
using NeptuneEvo.Functions;
using NeptuneEvo.Handles;
using NeptuneEvo.Players;
using NeptuneEvo.Players.Popup.List.Models;
using Newtonsoft.Json;
using Redage.SDK;

namespace NeptuneEvo.Fractions
{
    class GovernorElection : Script
    {
        private static readonly nLog Log = new nLog("Fractions.GovernorElection");

        private static readonly Vector3 BallotPosition = new Vector3(-543.0695f, -198.97208f, 38.219666f);
        private const float BallotHeading = -62.2228f;
        private const int MinAdminLevel = 5;
        private const int ResultsDays = 7;
        private const string StatePath = "settings/governorElection.json";

        private class ElectionState
        {
            public List<string> Candidates { get; set; } = new List<string>();
            public Dictionary<string, string> Votes { get; set; } = new Dictionary<string, string>();
            public DateTime OpenedAt { get; set; } = DateTime.MinValue;
            public DateTime ClosesAt { get; set; } = DateTime.MinValue;
            public bool ResultsAnnounced { get; set; } = false;
        }

        private static ElectionState State = new ElectionState();
        private static ExtTextLabel BallotLabel;
        private static ExtObject BallotObject;
        private static ExtColShape BallotShape;

        private static bool IsVotingOpen()
        {
            var now = DateTime.Now;
            return State.OpenedAt != DateTime.MinValue && now >= State.OpenedAt && now < State.ClosesAt;
        }

        private static bool IsResultsAvailable()
        {
            var now = DateTime.Now;
            return State.ClosesAt != DateTime.MinValue && now >= State.ClosesAt && now < State.ClosesAt.AddDays(ResultsDays);
        }

        private static Dictionary<string, int> GetResults()
        {
            var results = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            foreach (var candidate in State.Candidates)
                results[candidate] = 0;
            foreach (var vote in State.Votes.Values)
                if (results.ContainsKey(vote)) results[vote]++;
            return results;
        }

        private static void Load()
        {
            try
            {
                if (!File.Exists(StatePath))
                    return;
                var json = File.ReadAllText(StatePath);
                State = JsonConvert.DeserializeObject<ElectionState>(json) ?? new ElectionState();
            }
            catch (Exception e)
            {
                Log.Write($"Load Exception: {e.ToString()}");
            }
        }

        private static void Save()
        {
            try
            {
                var dir = Path.GetDirectoryName(StatePath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);
                File.WriteAllText(StatePath, JsonConvert.SerializeObject(State, Formatting.Indented));
            }
            catch (Exception e)
            {
                Log.Write($"Save Exception: {e.ToString()}");
            }
        }

        private static void UpdateLabel()
        {
            try
            {
                if (BallotLabel != null && BallotLabel.Exists)
                    BallotLabel.Delete();

                string text;
                if (IsVotingOpen())
                    text = "~y~Выборы губернатора~w~\nГолосование открыто\n~w~Нажмите\n~r~'Взаимодействие'";
                else if (IsResultsAvailable())
                    text = "~y~Выборы губернатора~w~\nГолосование завершено\n~w~Нажмите, чтобы увидеть результаты";
                else
                    text = "~y~Выборы губернатора~w~\nВыборы сейчас не проходят";

                BallotLabel = (ExtTextLabel) NAPI.TextLabel.CreateTextLabel(text, BallotPosition + new Vector3(0, 0, 1.1), 8f, 0.4f, 0, new Color(255, 255, 255), false, 0);
            }
            catch (Exception e)
            {
                Log.Write($"UpdateLabel Exception: {e.ToString()}");
            }
        }

        private static void AnnounceWinner()
        {
            try
            {
                if (State.ResultsAnnounced || State.ClosesAt == DateTime.MinValue || DateTime.Now < State.ClosesAt)
                    return;

                State.ResultsAnnounced = true;
                Save();

                var results = GetResults();
                var winner = results.OrderByDescending(v => v.Value).FirstOrDefault();

                if (winner.Key == null || winner.Value == 0)
                    NAPI.Chat.SendChatMessageToAll("~y~[ВЫБОРЫ] ~w~Голосование за губернатора завершено. Победитель не определён.");
                else
                    NAPI.Chat.SendChatMessageToAll($"~y~[ВЫБОРЫ] ~w~Голосование за губернатора завершено! Победитель: ~g~{winner.Key}~w~ ({winner.Value} голосов). Результаты доступны у урны {ResultsDays} дней.");
            }
            catch (Exception e)
            {
                Log.Write($"AnnounceWinner Exception: {e.ToString()}");
            }
        }

        [ServerEvent(Event.ResourceStart)]
        public void OnResourceStart()
        {
            try
            {
                Load();

                BallotShape = CustomColShape.CreateCylinderColShape(BallotPosition, 1.5f, 2, 0, ColShapeEnums.GovernorBallot);

                PedSystem.Repository.CreateQuest("a_m_y_business_01", new Vector3(-543.0695f, -198.97208f, 38.22f), 117.7772f, title: "~y~NPC~w~ Владимир\nСбор бюллетеней", colShapeEnums: ColShapeEnums.GovernorBallot);

                UpdateLabel();
            }
            catch (Exception e)
            {
                Log.Write($"OnResourceStart Exception: {e.ToString()}");
            }
        }

        [Interaction(ColShapeEnums.GovernorBallot)]
        public static void OnBallot(ExtPlayer player)
        {
            try
            {
                if (!player.IsCharacterData()) return;

                AnnounceWinner();

                if (IsVotingOpen())
                {
                    OpenVoteMenu(player);
                    return;
                }

                if (IsResultsAvailable())
                {
                    OpenResultsMenu(player);
                    return;
                }

                Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, "Выборы сейчас не проходят", 3000);
            }
            catch (Exception e)
            {
                Log.Write($"OnBallot Exception: {e.ToString()}");
            }
        }

        private static void OpenVoteMenu(ExtPlayer player)
        {
            try
            {
                var characterData = player.GetCharacterData();
                if (characterData == null) return;

                if (characterData.LVL < Main.ServerSettings.MinVoteLvl)
                {
                    Notify.Send(player, NotifyType.Alert, NotifyPosition.BottomCenter, $"Голосовать можно с {Main.ServerSettings.MinVoteLvl} уровня", 3000);
                    return;
                }

                string uuid = characterData.UUID.ToString();
                if (State.Votes.ContainsKey(uuid))
                {
                    Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, "Вы уже проголосовали на этих выборах", 3000);
                    return;
                }

                if (State.Candidates.Count == 0)
                {
                    Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, "Кандидатов пока нет", 3000);
                    return;
                }

                var frameList = new FrameListData();
                frameList.Header = "Выборы губернатора";
                frameList.Callback = CallbackVote;

                for (int i = 0; i < State.Candidates.Count; i++)
                    frameList.List.Add(new ListData(State.Candidates[i], i));

                Players.Popup.List.Repository.Open(player, frameList);
            }
            catch (Exception e)
            {
                Log.Write($"OpenVoteMenu Exception: {e.ToString()}");
            }
        }

        private static void CallbackVote(ExtPlayer player, object listItem)
        {
            try
            {
                if (!(listItem is int index)) return;
                if (!player.IsCharacterData()) return;
                if (!IsVotingOpen()) return;
                if (player.Position.DistanceTo(BallotPosition) > 4) return;

                var characterData = player.GetCharacterData();
                if (characterData == null) return;

                string uuid = characterData.UUID.ToString();
                if (State.Votes.ContainsKey(uuid)) return;
                if (index < 0 || index >= State.Candidates.Count) return;

                string candidate = State.Candidates[index];
                State.Votes[uuid] = candidate;
                Save();

                Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, $"Ваш голос за {candidate} учтён", 3000);
            }
            catch (Exception e)
            {
                Log.Write($"CallbackVote Exception: {e.ToString()}");
            }
        }

        private static void OpenResultsMenu(ExtPlayer player)
        {
            try
            {
                var results = GetResults();
                var sorted = results.OrderByDescending(v => v.Value).ToList();
                int max = sorted.Count > 0 ? sorted[0].Value : 0;

                var frameList = new FrameListData();
                frameList.Header = $"Результаты выборов губернатора ({State.ClosesAt:dd.MM.yyyy HH:mm})";
                frameList.Callback = CallbackResults;

                int place = 1;
                foreach (var item in sorted)
                {
                    string prefix = item.Value == max && max > 0 ? "~g~★ " : "";
                    frameList.List.Add(new ListData($"{prefix}{place}. {item.Key} - {item.Value} голосов", place));
                    place++;
                }

                Players.Popup.List.Repository.Open(player, frameList);
            }
            catch (Exception e)
            {
                Log.Write($"OpenResultsMenu Exception: {e.ToString()}");
            }
        }

        private static void CallbackResults(ExtPlayer player, object listItem)
        {
            // Результаты только для просмотра
        }

        [Command("gov")]
        public static void GovernorCommand(ExtPlayer player, string action = "", string value = "")
        {
            try
            {
                var characterData = player.GetCharacterData();
                if (characterData == null) return;

                if (characterData.AdminLVL < MinAdminLevel)
                {
                    Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Недостаточно прав", 3000);
                    return;
                }

                action = (action ?? "").ToLower();

                switch (action)
                {
                    case "add":
                        {
                            if (string.IsNullOrWhiteSpace(value))
                            {
                                Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, "Используй: /gov add <ник>", 3000);
                                return;
                            }
                            if (State.Candidates.Any(c => c.Equals(value, StringComparison.OrdinalIgnoreCase)))
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Такой кандидат уже есть", 3000);
                                return;
                            }
                            if (State.Candidates.Count >= 12)
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Максимум 12 кандидатов", 3000);
                                return;
                            }
                            State.Candidates.Add(value);
                            Save();
                            Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, $"Кандидат {value} добавлен", 3000);
                            return;
                        }
                    case "remove":
                        {
                            if (string.IsNullOrWhiteSpace(value)) return;
                            int removed = State.Candidates.RemoveAll(c => c.Equals(value, StringComparison.OrdinalIgnoreCase));
                            if (removed == 0)
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Кандидат не найден", 3000);
                                return;
                            }
                            foreach (var key in State.Votes.Where(v => v.Value.Equals(value, StringComparison.OrdinalIgnoreCase)).Select(v => v.Key).ToList())
                                State.Votes.Remove(key);
                            Save();
                            Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, $"Кандидат {value} удалён", 3000);
                            return;
                        }
                    case "open":
                        {
                            if (State.Candidates.Count < 2)
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Нужно минимум 2 кандидата", 3000);
                                return;
                            }
                            if (IsVotingOpen())
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Голосование уже открыто", 3000);
                                return;
                            }
                            State.OpenedAt = DateTime.Now;
                            State.ClosesAt = DateTime.Now.AddHours(24);
                            State.Votes.Clear();
                            State.ResultsAnnounced = false;
                            Save();
                            UpdateLabel();
                            NAPI.Chat.SendChatMessageToAll("~y~[ВЫБОРЫ] ~w~Началось голосование за губернатора! Урна находится у мэрии. Голосование продлится 24 часа.");
                            Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, "Голосование открыто на 24 часа", 3000);
                            return;
                        }
                    case "close":
                        {
                            if (!IsVotingOpen())
                            {
                                Notify.Send(player, NotifyType.Error, NotifyPosition.BottomCenter, "Голосование не открыто", 3000);
                                return;
                            }
                            State.ClosesAt = DateTime.Now;
                            Save();
                            UpdateLabel();
                            AnnounceWinner();
                            return;
                        }
                    case "status":
                        {
                            string status = IsVotingOpen()
                                ? $"открыто до {State.ClosesAt:dd.MM.yyyy HH:mm}"
                                : (IsResultsAvailable() ? $"закрыто, результаты до {State.ClosesAt.AddDays(ResultsDays):dd.MM.yyyy HH:mm}" : "неактивно");
                            Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, $"Голосование: {status}. Кандидатов: {State.Candidates.Count}. Голосов: {State.Votes.Count}", 5000);
                            return;
                        }
                    case "results":
                        {
                            var results = GetResults().OrderByDescending(v => v.Value);
                            string text = string.Join(", ", results.Select(v => $"{v.Key}: {v.Value}"));
                            Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, string.IsNullOrEmpty(text) ? "Голосов пока нет" : text, 8000);
                            return;
                        }
                    case "reset":
                        {
                            State = new ElectionState();
                            Save();
                            UpdateLabel();
                            Notify.Send(player, NotifyType.Success, NotifyPosition.BottomCenter, "Выборы сброшены", 3000);
                            return;
                        }
                    default:
                        Notify.Send(player, NotifyType.Info, NotifyPosition.BottomCenter, "/gov add <ник> | remove <ник> | open | close | status | results | reset", 5000);
                        return;
                }
            }
            catch (Exception e)
            {
                Log.Write($"GovernorCommand Exception: {e.ToString()}");
            }
        }
    }
}
