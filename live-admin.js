import {
  auth,
  db,
  collection,
  doc,
  getDocs,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
} from "./firebase.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const ACTIONS = [
  { id: "kick", label: "Кик", level: 2, reason: true },
  { id: "mute", label: "Мут", level: 2, reason: true },
  { id: "warn", label: "Варн", level: 3, reason: true },
  { id: "ban", label: "Бан", level: 4, reason: true },
  { id: "givemoney", label: "Выдать деньги", level: 8 },
  { id: "setadminrank", label: "Изменить ранг", level: 7 }
];

let players = [];
let selectedSid = null;
let stopPlayers = null;
let stopServer = null;
let stopCommand = null;

function status(text, error = false) {
  const element = document.getElementById("live-status");
  if (!element) return;
  element.textContent = text;
  element.className = error
    ? "text-xs font-semibold text-red-300"
    : "text-xs font-semibold text-emerald-300";
}

function showMessage(text, error = false) {
  const element = document.getElementById("live-message");
  if (!element) return;
  element.hidden = false;
  element.textContent = text;
  element.className = "rounded-md border p-3 text-sm " +
    (error ? "border-red-400/40 text-red-200" : "border-emerald-400/40 text-emerald-200");
}

function drawPlayers() {
  const list = document.getElementById("live-player-list");
  const search = (document.getElementById("live-search")?.value || "").trim().toLowerCase();
  if (!list) return;

  const shown = players.filter(player =>
    !search || [player.name, player.sid, player.uuid].join(" ").toLowerCase().includes(search)
  );

  const count = document.getElementById("live-count");
  if (count) count.textContent = shown.length + " / " + players.length + " игроков";

  if (!shown.length) {
    list.textContent = players.length
      ? "Игроки по этому запросу не найдены."
      : "На сервере пока нет игроков онлайн.";
    return;
  }

  list.innerHTML = shown.map(player =>
    '<button type="button" data-sid="' + Number(player.sid) +
    '" class="flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left ' +
    (Number(player.sid) === Number(selectedSid)
      ? "border-accent/50 bg-accent/10"
      : "border-transparent hover:bg-white/5") +
    '">' +
    '<span class="flex size-9 items-center justify-center rounded-md bg-accent/15 font-bold text-accent">' +
    esc(String(player.name || "?").slice(0, 1).toUpperCase()) + "</span>" +
    '<span class="min-w-0 flex-1"><b class="block truncate text-sm text-white">' +
    esc(player.name) + '</b><small class="text-xs text-text-muted">SID ' +
    Number(player.sid) + " · UUID " + Number(player.uuid) + " · ADM " +
    Number(player.adminLevel) + "</small></span>" +
    '<span class="text-xs text-text-secondary">' +
    Number(player.money).toLocaleString("ru-RU") + " $</span></button>"
  ).join("");

  list.querySelectorAll("[data-sid]").forEach(button => {
    button.addEventListener("click", () => selectPlayer(Number(button.dataset.sid)));
  });
}

function selectPlayer(sid) {
  selectedSid = sid;
  const player = players.find(item => Number(item.sid) === sid);
  if (!player) return;

  const selected = document.getElementById("live-selected");
  if (selected) {
    selected.innerHTML = '<b class="text-white">' + esc(player.name) + '</b>' +
      '<div class="mt-1 text-xs text-text-muted">SID ' + Number(player.sid) +
      " · UUID " + Number(player.uuid) + " · ADM " + Number(player.adminLevel) + "</div>";
  }

  const submit = document.getElementById("live-submit");
  if (submit) submit.disabled = false;
  drawPlayers();
}

function formatDate(value) {
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ru-RU");
}

function listenServer() {
  if (stopServer) stopServer();

  stopServer = onSnapshot(doc(db, "serverStatus", "main"), snapshot => {
    const data = snapshot.exists() ? snapshot.data() : {};
    const updatedAt = data.updatedAt && typeof data.updatedAt.toDate === "function"
      ? data.updatedAt.toDate().getTime()
      : 0;
    const fresh = updatedAt > 0 && Date.now() - updatedAt < 30000;

    const online = document.getElementById("live-online");
    if (online) online.textContent = fresh && data.online ? String(data.onlineCount ?? 0) : "—";

    if (fresh && data.online) {
      status("Игровой сервер подключён к Firebase", false);
    } else {
      status("Игровой сервер не подключён", true);
    }
  }, error => status("Firebase: " + error.message, true));
}

function listenPlayers() {
  if (stopPlayers) stopPlayers();

  const playersQuery = query(collection(db, "serverPlayers"), where("online", "==", true));
  stopPlayers = onSnapshot(playersQuery, snapshot => {
    players = snapshot.docs.map(item => {
      const data = item.data();
      return { ...data, sid: Number(data.sid ?? item.id) };
    }).sort((a, b) => Number(a.sid) - Number(b.sid));

    drawPlayers();

    if (selectedSid !== null && !players.some(item => Number(item.sid) === Number(selectedSid))) {
      selectedSid = null;
      const selected = document.getElementById("live-selected");
      if (selected) selected.textContent = "Игрок вышел с сервера.";
      const submit = document.getElementById("live-submit");
      if (submit) submit.disabled = true;
    }
  }, error => {
    players = [];
    selectedSid = null;
    drawPlayers();
    status("Не удалось получить список игроков: " + error.message, true);
  });
}

function updateFields() {
  const type = document.getElementById("live-type")?.value;
  const durationWrap = document.getElementById("live-duration-wrap");
  const amountWrap = document.getElementById("live-amount-wrap");
  const rankWrap = document.getElementById("live-rank-wrap");
  const durationLabel = document.getElementById("live-duration-label");

  if (durationWrap) durationWrap.hidden = !["mute", "ban"].includes(type);
  if (amountWrap) amountWrap.hidden = type !== "givemoney";
  if (rankWrap) rankWrap.hidden = type !== "setadminrank";
  if (durationLabel) {
    durationLabel.textContent = type === "ban"
      ? "Срок блокировки (дни)"
      : "Срок мута (минуты)";
  }
}

async function submitAction(event) {
  event.preventDefault();

  const player = players.find(item => Number(item.sid) === Number(selectedSid));
  if (!player) {
    showMessage("Сначала выбери онлайн-игрока.", true);
    return;
  }

  const type = document.getElementById("live-type").value;
  const payload = {
    type,
    sid: Number(player.sid),
    reason: document.getElementById("live-reason").value.trim(),
    duration: Number(document.getElementById("live-duration").value || 0),
    amount: Number(document.getElementById("live-amount").value || 0),
    rank: Number(document.getElementById("live-rank").value || 0)
  };

  if (["kick", "ban", "mute", "warn"].includes(type) && !payload.reason) {
    showMessage("Укажи причину наказания.", true);
    return;
  }

  if (!auth.currentUser) {
    showMessage("Сеанс Firebase Authentication завершён. Войди заново.", true);
    return;
  }

  const label = (ACTIONS.find(action => action.id === type) || {}).label || type;
  if (!confirm("Подтвердить действие «" + label + "» для " +
    player.name + " (SID " + player.sid + ")?")) return;

  const button = document.getElementById("live-submit");
  if (button) {
    button.disabled = true;
    button.textContent = "ОТПРАВЛЯЕМ…";
  }

  try {
    if (stopCommand) {
      stopCommand();
      stopCommand = null;
    }

    const command = await addDoc(collection(db, "adminCommands"), {
      ...payload,
      actorUid: auth.currentUser.uid,
      status: "pending",
      createdAt: serverTimestamp()
    });

    showMessage("Команда отправлена игровому серверу. Ожидаем подтверждение выполнения…");

    stopCommand = onSnapshot(doc(db, "adminCommands", command.id), snapshot => {
      if (!snapshot.exists()) return;
      const data = snapshot.data();

      if (data.status === "processing") {
        showMessage("Игровой сервер выполняет команду…");
      } else if (data.status === "completed" || data.status === "failed") {
        showMessage(data.message || (data.status === "completed" ? "Выполнено." : "Команда отклонена."),
          data.status !== "completed");
        document.getElementById("live-reason").value = "";
        if (stopCommand) {
          stopCommand();
          stopCommand = null;
        }
      }
    }, error => showMessage("Не удалось получить результат команды: " + error.message, true));
  } catch (error) {
    showMessage(error.message || "Не удалось отправить команду в Firestore.", true);
  } finally {
    if (button) {
      button.textContent = "Выполнить действие";
      button.disabled = selectedSid === null;
    }
  }
}

async function loadAudit() {
  const box = document.getElementById("live-audit");
  if (!box) return;

  try {
    const auditQuery = query(
      collection(db, "adminAudit"),
      orderBy("createdAt", "desc"),
      limit(200)
    );
    const result = await getDocs(auditQuery);
    const rows = result.docs.map(item => item.data());

    box.hidden = false;
    if (!rows.length) {
      box.textContent = "Записей пока нет.";
      return;
    }

    box.innerHTML = '<div class="overflow-x-auto"><table class="w-full text-left text-xs">' +
      '<thead><tr class="border-b border-border text-text-muted">' +
      '<th class="p-2">Время</th><th class="p-2">Сотрудник</th>' +
      '<th class="p-2">Действие</th><th class="p-2">SID</th>' +
      '<th class="p-2">Результат</th></tr></thead><tbody>' +
      rows.map(row => '<tr class="border-b border-border/60 text-text-secondary">' +
        '<td class="whitespace-nowrap p-2">' + esc(formatDate(row.createdAt)) + "</td>" +
        '<td class="p-2">' + esc(row.actorName) + "</td>" +
        '<td class="p-2">' + esc(row.action) + "</td>" +
        '<td class="p-2">' + esc(row.targetSid ?? "") + "</td>" +
        '<td class="p-2">' + esc(row.message || "") + "</td></tr>").join("") +
      "</tbody></table></div>";
  } catch (error) {
    box.hidden = false;
    box.textContent = "Не удалось загрузить журнал: " + error.message;
  }
}

export function renderLiveAdmin() {
  const level = Number(window.LUMIERA_USER?.level || 0);
  const allowed = ACTIONS.filter(action => level >= action.level);

  return '<div class="flex min-h-0 flex-1 flex-col gap-3">' +
    '<div class="flex flex-wrap items-start justify-between gap-3"><div>' +
    '<h1 class="text-xl font-bold text-white">LIVE ADMIN</h1>' +
    '<p class="mt-1 text-sm text-text-muted">Онлайн-игроки и действия через RedAge v3 / Firebase</p>' +
    '</div><div class="text-right"><div id="live-status" class="text-xs text-amber-300">Подключаемся к Firebase…</div>' +
    '<div class="mt-1 text-xs text-text-muted">Онлайн: <b id="live-online" class="text-white">—</b></div></div></div>' +
    '<div class="grid min-h-0 flex-1 gap-3 xl:grid-cols-2">' +
    '<section class="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">' +
    '<div class="border-b border-border p-3"><input id="live-search" type="search" placeholder="Поиск по нику, SID или UUID…" class="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-white">' +
    '<div id="live-count" class="mt-2 text-xs text-text-muted">Загрузка…</div></div>' +
    '<div id="live-player-list" class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">Подключаемся…</div></section>' +
    '<section class="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-background-secondary p-4">' +
    '<div><div class="text-xs font-bold uppercase text-text-muted">Выбранный игрок</div>' +
    '<div id="live-selected" class="mt-2 rounded-md border border-border bg-background p-3 text-sm text-text-muted">Выбери игрока слева.</div></div>' +
    '<form id="live-form" class="flex flex-col gap-3"><div><label for="live-type" class="mb-1 block text-xs text-text-muted">Действие</label>' +
    '<select id="live-type" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white">' +
    allowed.map(action => '<option value="' + action.id + '">' + action.label + "</option>").join("") +
    "</select></div>" +
    '<div id="live-duration-wrap"><label id="live-duration-label" for="live-duration" class="mb-1 block text-xs text-text-muted">Срок мута (минуты)</label>' +
    '<input id="live-duration" type="number" min="1" max="10080" value="30" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>' +
    '<div id="live-amount-wrap" hidden><label for="live-amount" class="mb-1 block text-xs text-text-muted">Сумма</label>' +
    '<input id="live-amount" type="number" min="-1000000" max="1000000" value="1000" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>' +
    '<div id="live-rank-wrap" hidden><label for="live-rank" class="mb-1 block text-xs text-text-muted">Новый ранг (1–8)</label>' +
    '<input id="live-rank" type="number" min="1" max="8" value="1" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>' +
    '<div><label for="live-reason" class="mb-1 block text-xs text-text-muted">Причина / комментарий</label>' +
    '<textarea id="live-reason" maxlength="160" rows="3" placeholder="Причина наказания" class="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-white"></textarea></div>' +
    '<button id="live-submit" type="submit" disabled class="h-10 rounded-md bg-accent px-4 text-sm font-bold text-white disabled:opacity-40">Выполнить действие</button>' +
    '<div id="live-message" hidden role="status" aria-live="polite"></div></form>' +
    '<p class="rounded-md border border-border bg-background p-3 text-xs leading-5 text-text-muted">Команды записываются в Firestore и выполняются игровым сервером. Успех показывается только после ответа NeptuneEvo.</p>' +
    "</section></div>" +
    '<section class="rounded-lg border border-border bg-background-secondary p-3"><div class="flex items-center justify-between gap-3"><div>' +
    '<b class="text-sm text-white">Журнал административных действий</b><p class="mt-1 text-xs text-text-muted">Доступен только уровню 9.</p></div>' +
    '<button id="live-audit-button" type="button" ' + (level < 9 ? "disabled" : "") +
    ' class="h-8 rounded-md border border-border bg-background px-3 text-xs text-white disabled:opacity-40">Открыть журнал</button></div>' +
    '<div id="live-audit" hidden class="mt-3"></div></section></div>';
}

export function wireLiveAdmin() {
  if (stopPlayers) stopPlayers();
  if (stopServer) stopServer();
  if (stopCommand) stopCommand();

  players = [];
  selectedSid = null;

  document.getElementById("live-search")?.addEventListener("input", drawPlayers);
  document.getElementById("live-type")?.addEventListener("change", updateFields);
  document.getElementById("live-form")?.addEventListener("submit", submitAction);
  document.getElementById("live-audit-button")?.addEventListener("click", loadAudit);

  updateFields();
  listenServer();
  listenPlayers();
  drawPlayers();
}
