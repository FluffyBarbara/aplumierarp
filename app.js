import { t as I18N } from './i18n.js';
import { renderLiveAdmin, wireLiveAdmin } from './live-admin.js';
import { auth, db, signInWithEmailAndPassword, onAuthStateChanged, signOut, doc, getDoc } from './firebase.js';

const LANG = 'ru';
const T = I18N[LANG] || I18N.ru;
const isStr = (v) => typeof v === 'string';
const tr = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), T);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const root = document.getElementById('root');
let ICONS = {};
let LOGIN_HTML = '';
let loginNotice = '';

const icon = (name, cls = '') => {
  const ic = ICONS[name] || ICONS.Circle || { viewBox: '0 0 24 24', content: '' };
  const hasSize = /(^|\s)size-|(^|\s)w-|(^|\s)h-/.test(cls);
  const finalCls = hasSize ? cls : `${cls} size-4`.trim();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ic.viewBox}" fill="currentColor" class="${finalCls}" aria-hidden="true">${ic.content}</svg>`;
};

const k = (key) => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

const KEY_ROUTES = { rightsOverride: '/rights' };
const routeFor = (key, parent = '') =>
  KEY_ROUTES[key] ? parent + KEY_ROUTES[key] : parent + '/' + k(key);

const SECTIONS = [
  {
    id: 'core',
    items: [
      ['dashboard', 'Dashboard', 'dashboard'],
      ['liveAdmin', 'ShieldCheck', 'liveAdmin'],
      ['map', 'MapIcon', 'map'],
      ['serverCommands', 'Command', 'commands'],
      ['console', 'Terminal', 'console'],
      ['punishments', 'Gavel', 'table'],
      ['absences', 'Calendar', 'table'],
      ['skillHints', 'BookOpen', 'cards'],
      ['sqlConsole', 'Database', 'sql'],
    ],
  },
  {
    id: 'cheatHunters',
    items: [
      ['cheatHuntersDatabase', 'Crosshair', 'table'],
      ['cheatHuntersFaq', 'HelpCircle', 'cards'],
      ['cheatHuntersStats', 'BarChart', 'stats'],
    ],
  },
  {
    id: 'moderation',
    items: [
      ['anomalies', 'Siren', 'table'],
      ['bans', 'Block', 'table'],
      ['paymentsBlocked', 'CreditCard', 'table'],
      ['whitelist', 'Shield', 'table'],
      ['users', 'User', 'table'],
      ['reports', 'Report', 'table'],
      ['punishments', 'Gavel', 'table'],
      ['globalBans', 'Shield', 'table'],
      [
        'rules',
        'BookBookmark',
        'group',
        [
          ['generalRules', 'BookOpen', 'cards'],
          ['criminalRules', 'NoEntry', 'cards'],
          ['gosRules', 'Landmark', 'cards'],
        ],
      ],
      ['families', 'Group', 'table'],
      ['fractions', 'Flag', 'table'],
      ['adminPenalties', 'Ruble', 'table'],
      ['absences', 'Calendar', 'table'],
      ['training', 'School', 'cards'],
      ['standaloneTests', 'ClipboardCheck', 'table'],
      ['cheatHuntersReports', 'Report', 'table'],
      ['reportCheater', 'AlertShield', 'cards'],
    ],
  },
  {
    id: 'economy',
    items: [
      ['accounts', 'UserCircle', 'table'],
      ['deposits', 'PiggyBank', 'table'],
      ['items', 'Package', 'table'],
      ['vehicles', 'Car', 'table'],
      ['rouletteItems', 'Gem', 'table'],
      ['skills', 'Bolt', 'table'],
      ['lawyers', 'Scale', 'table'],
      ['freeMcPromo', 'Gift', 'table'],
      ['bonusCodes', 'Key', 'table'],
      ['mailRewards', 'Envelope', 'table'],
      ['giveaways', 'TreasureChest', 'table'],
    ],
  },
  {
    id: 'content',
    items: [
      ['news', 'File', 'table'],
      ['vacancies', 'Briefcase', 'table'],
      ['specials', 'Palette', 'table'],
      ['twitchStreamers', 'Video', 'table'],
    ],
  },
  {
    id: 'analytics',
    items: [
      [
        'statistics',
        'BarChart',
        'group',
        [
          ['statisticsReports', 'BarChart', 'stats'],
          ['statisticsBans', 'Block', 'stats'],
          ['statisticsSportsbook', 'Dice6', 'stats'],
          ['statisticsClothes', 'TShirt', 'stats'],
          ['statisticsVehicles', 'Car', 'stats'],
          ['statisticsAnomalies', 'AlertTriangle', 'stats'],
          ['statisticsSqlQueries', 'Database', 'stats'],
          ['statisticsAbsences', 'Calendar', 'stats'],
        ],
      ],
      [
        'logs',
        'Scroll',
        'group',
        [
          ['adminLogs', 'Gavel', 'table'],
          ['fractionLogs', 'Flag', 'table'],
          ['itemLogs', 'Package', 'table'],
          ['propertyLogs', 'Landmark', 'table'],
          ['tradeLogs', 'ArrowRightLeft', 'table'],
          ['marketplaceTradingLogs', 'ShoppingBag', 'table'],
          ['fractionsMoneyLogs', 'Coins', 'table'],
          ['moneyLogs', 'Dollar', 'table'],
          ['familyLogs', 'Group', 'table'],
          ['familyMoneyLogs', 'PiggyBank', 'table'],
          ['chipsLogs', 'Dice6', 'table'],
          ['callLogs', 'Phone', 'table'],
          ['phoneHistory', 'Phone', 'table'],
          ['phoneSms', 'Message', 'table'],
          ['sessionLogs', 'History', 'table'],
          ['nameLogs', 'UserIdCard', 'table'],
          ['captureLogs', 'Target', 'table'],
          ['familyWarsLogs', 'Sword', 'table'],
          ['userLogs', 'User', 'table'],
          ['arrestLogs', 'Lock', 'table'],
          ['criminalRecordsLogs', 'FileReport', 'table'],
          ['wantedLogs', 'Radar', 'table'],
          ['lawyerLogs', 'Scale', 'table'],
          ['ticketLogs', 'Ticket', 'table'],
          ['weazelNewsLogs', 'Megaphone', 'table'],
          ['logsConsole', 'Terminal', 'console'],
        ],
      ],
      [
        'elections',
        'Landmark',
        'group',
        [
          ['electionCandidates', 'Crown', 'table'],
          ['electionVoteLogs', 'Poll', 'table'],
        ],
      ],
      ['map', 'MapIcon', 'map'],
      ['capturesMap', 'Radar', 'map'],
      ['masterAccounts', 'ContactBook', 'table'],
      ['masterUserLogs', 'History', 'table'],
    ],
  },
  {
    id: 'system',
    items: [
      [
        'settings',
        'Gear',
        'group',
        [
          ['minigamesSettings', 'Joystick', 'settings'],
          ['sportsbookSettings', 'Dice6', 'settings'],
          ['sangSettings', 'Pulse', 'settings'],
          ['airdropSettings', 'Rocket', 'settings'],
          ['greenSettings', 'Tree', 'settings'],
          ['serverSettings', 'Server', 'settings'],
          ['rightsOverride', 'Key', 'rights'],
        ],
      ],
      ['sqlConsole', 'Database', 'sql'],
    ],
  },
];

const ROUTES = new Map();
function indexRoutes() {
  for (const sec of SECTIONS) {
    for (const it of sec.items) {
      const [key, , kind, children] = it;
      const base = routeFor(key);
      ROUTES.set(base, { key, kind, section: sec.id, ns: key, icon: it[1] });
      if (children) {
        for (const c of children) {
          ROUTES.set(routeFor(c[0], base), {
            key: c[0],
            kind: c[2],
            section: sec.id,
            parent: key,
            ns: key === 'logs' ? 'logs' : key === 'settings' ? 'settings' : key === 'statistics' ? 'statistics' : key,
            parentNs: key,
            icon: c[1],
          });
        }
      }
    }
  }
}
indexRoutes();

const sidebarTitle = (key) => {
  const nav = tr(`navigation.${key}`);
  if (isStr(nav)) return nav;
  return titleOf(key);
};
const titleOf = (key) => {
  const a = tr(`pageTitles.${key}`);
  if (isStr(a)) return a;
  const b = tr(`navigation.${key}`);
  if (isStr(b)) return b;
  const stripped = key.replace(/^(logs|statistics|settings)/, '');
  if (stripped && stripped !== key) {
    const c = tr(`navigation.${stripped}`);
    if (isStr(c)) return `${c}`;
  }
  return key;
};
const sectionLabel = (id) => {
  const v = tr(`sidebar.sections.${id}`);
  return isStr(v) ? v : id;
};

let labelCache = {};
function findLabel(candidates) {
  const ck = candidates.join('|');
  if (ck in labelCache) return labelCache[ck];
  let out = '';
  for (const c of candidates) {
    for (const nsName of Object.keys(T)) {
      const ns = T[nsName];
      if (!ns || typeof ns !== 'object') continue;
      if (isStr(ns[c])) { out = ns[c]; break; }
      for (const sub of Object.keys(ns)) {
        const o = ns[sub];
        if (o && typeof o === 'object' && isStr(o[c])) { out = o[c]; break; }
      }
      if (out) break;
    }
    if (out) break;
  }
  labelCache[ck] = out;
  return out;
}

const LABELS = {
  id: findLabel(['id', 'Id']) || 'ID',
  date: findLabel(['createdAt', 'banStart', 'date', 'lastVisit', 'time']) || 'Дата',
  player: findLabel(['accountName', 'playerName', 'user', 'account', 'name']) || 'Игрок',
  admin: findLabel(['banByAdmin', 'adminName', 'admin', 'leader', 'moderator']) || 'Администратор',
  server: tr('common.server') || 'Сервер',
  desc: findLabel(['banReason', 'reason', 'description', 'text', 'comment']) || 'Описание',
  status: findLabel(['status', 'state']) || 'Статус',
  actions: tr('common.actions'),
  all: tr('common.all'),
  search: tr('common.searchPlaceholder'),
  export: tr('common.export'),
  create: tr('common.create'),
  filters: tr('common.applyFilters'),
  clearFilters: tr('common.clearFilters'),
  page: tr('common.page'),
  of: tr('common.of'),
  records: tr('common.records'),
  noResults: tr('common.noResults'),
  noResultsDesc: tr('common.noResultsDescription'),
  noData: tr('common.noData'),
  allServers: tr('common.allServers'),
  active: tr('common.active'),
  inactive: tr('common.inactive'),
  enabled: tr('common.enabled'),
  disabled: tr('common.disabled'),
  save: tr('common.save'),
  refresh: tr('common.refresh'),
  level: tr('common.level'),
  day: tr('common.day'),
  week: tr('common.week'),
  month: tr('common.month'),
};

const SERVERS = [
  { id: 'ru1', name: 'Сервер 01', color: '#629F8E', online: 412 },
  { id: 'ru2', name: 'Сервер 02', color: '#E25C40', online: 368 },
  { id: 'ru3', name: 'Сервер 03', color: '#77BDE9', online: 301 },
  { id: 'ru4', name: 'Сервер 04', color: '#E58139', online: 276 },
  { id: 'ru5', name: 'Сервер 05', color: '#FFDC61', online: 244 },
  { id: 'de1', name: 'Сервер 06', color: '#3D71D5', online: 189 },
  { id: 'pl1', name: 'Сервер 07', color: '#FFC85D', online: 152 },
  { id: 'eu1', name: 'Сервер 08', color: '#6CD675', online: 118 },
];

const PLAYERS = [
  'Marko_Soeht', 'Jane_Smith', 'Mike_Johnson', 'Tony_Brown', 'Kate_Wilson',
  'Robert_Claw', 'Anna_Belova', 'Max_Keller', 'Oleg_Smirnov', 'Lisa_Moreno',
];
const ADMINS = ['Administrator', 'moderator1', 'helper2', 'Steve_Rogers', 'Nikita_Volkov'];
const REASONS = [
  'Читы / speedhack', 'Оскорбление персонала', 'DM без RP', 'Метагейминг',
  'Нарушение правил §4.2', 'Реклама сторонних ресурсов',
];

const rnd = (seed) => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

function mockValue(colKey, i) {
  const key = String(colKey).toLowerCase();
  if (key === 'id' || /(^|[^a-z])id$/.test(key)) return String(10240 + i * 137 + Math.floor(rnd(i) * 40));
  if (/(date|time|start|end|created|visit|since)/.test(key)) {
    const m = String(1 + (i % 9)).padStart(2, '0');
    const d = String(2 + ((i * 3) % 26)).padStart(2, '0');
    return `2026-${m}-${d} ${String(9 + (i % 12)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`;
  }
  if (/(reason|description|text|comment|path|note)/.test(key)) return REASONS[i % REASONS.length];
  if (/(status|active|state)/.test(key)) return i % 3 === 0 ? LABELS.inactive : LABELS.active;
  if (/(server|project|region)/.test(key)) return SERVERS[i % SERVERS.length].name;
  if (/(admin|bannedby|unbannedby|leader|author|moderator|byadmin)/.test(key)) return ADMINS[i % ADMINS.length];
  if (/(name|user|account|player|login|author|target|owner|holder)/.test(key)) return PLAYERS[i % PLAYERS.length];
  if (/(balance|money|donate|sum|amount|price|bank)/.test(key)) return (1250 * (i + 4)).toLocaleString('ru-RU');
  if (/(count|total|online|qty|level|stars|points|percent|percent)/.test(key)) return String(1 + Math.floor(rnd(i + 3) * 96));
  if (/ip/.test(key)) return `10.${i % 12}.${i % 250}.24`;
  if (/(email)/.test(key)) return `${PLAYERS[i % PLAYERS.length].toLowerCase()}@mail.ru`;
  if (/(phone|social|rgsc|hwid)/.test(key)) return `${Math.floor(rnd(i + 7) * 9e8 + 1e8)}`;
  if (/(type|kind|category|gender|project)/.test(key)) return i % 2 ? '—' : 'RP';
  if (/(permanent|active|enabled|open)/.test(key)) return i % 2 ? LABELS.yes || 'Да' : LABELS.no || 'Нет';
  return i % 4 === 0 ? '—' : PLAYERS[(i + 3) % PLAYERS.length];
}

const PATTERN_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="49" height="64" viewBox="0 0 49 64" fill="none"><path d="M12.5 0L16 10.5L26.5 14L16 17.5L12.5 28L9 17.5L-1.5 14L9 10.5L12.5 0Z" fill="#9B7BFF" fill-opacity="0.12"/><path d="M37.5 35L40.5 44L49.5 47L40.5 50L37.5 59L34.5 50L25.5 47L34.5 44L37.5 35Z" fill="#9B7BFF" fill-opacity="0.10"/></svg>`;
const PATTERN = `background-color:#0e0e0e;background-image:url('data:image/svg+xml,${encodeURIComponent(PATTERN_SVG)}');background-position:0 0;background-repeat:repeat;background-size:49px 64px`;

let currentRoute = '/dashboard';
let collapsed = false;

const RECENT_KEY = 'lumiera-admin-recent';
let recentRoutes = ['serverCommands', 'map', 'console'].map((kk) => routeFor(kk));
try {
  const stored = JSON.parse(localStorage.getItem(RECENT_KEY) || 'null');
  if (Array.isArray(stored) && stored.length) recentRoutes = stored;
} catch (_) {}
function pushRecent(route) {
  recentRoutes = [route, ...recentRoutes.filter((r) => r !== route)].slice(0, 3);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentRoutes)); } catch (_) {}
}
function recentSectionHtml() {
  const items = recentRoutes
    .filter((r) => ROUTES.has(r))
    .map((r) => {
      const cfg = ROUTES.get(r);
      const isActive = currentRoute === r;
      return `<li class="list-none">${sidebarLink(r, cfg, isActive, false, false, true)}</li>`;
    })
    .join('');
  if (!items) return '';
  return `<section class="flex flex-col gap-1">
    <div class="group/section-header flex min-h-7 w-full items-center gap-1 pr-1">
      <span class="replica-section-label min-w-0 flex-1 truncate px-2 text-sm font-bold uppercase text-text-muted group-hover/section-header:text-text-secondary">${esc(
        tr('sidebar.recent')
      )}</span>
      <span class="ml-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon-muted transition-colors group-hover/section-header:text-white">${icon(
        'ChevronDown',
        'size-4'
      )}</span>
    </div>
    <ul class="flex flex-col gap-0.5">${items}</ul>
  </section>`;
}

function sidebarLink(route, cfg, isActive, asGroup, openState, plain) {
  const label = sidebarTitle(cfg.key);
  const ic = cfg.icon;
  const href = route;
  const base =
    'group/link relative flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md transition-colors no-underline';
  const state = isActive ? 'text-white' : 'hover:bg-white/5';
  const pad = 'px-3';
  const iconCls = `relative z-10 shrink-0 [&>svg]:size-4 ${isActive ? 'text-accent' : 'text-icon-muted group-hover/link:text-text-secondary'}`;
  const labelCls = `replica-label relative z-10 truncate flex-1 text-left ${
    isActive ? 'text-sm text-white' : 'text-sm font-medium text-white/80 group-hover/link:text-white'
  }`;
  const activeBg = isActive ? '<span aria-hidden="true" class="absolute inset-0 rounded-md bg-white/10"></span>' : '';
  const mark = plain ? '' : `<span class="${iconCls}">${icon(ic)}</span>`;
  const chevron = asGroup
    ? `<span class="relative z-10 ml-auto size-4 shrink-0 text-text-secondary transition-transform duration-200 group-hover/link:text-white ${
        openState ? 'rotate-90 text-white' : ''
      }">${icon('ChevronRight', 'size-4')}</span>`
    : '';
  return `<div role="button" tabindex="0" aria-current="${isActive ? 'page' : 'false'}" data-route="${href}" class="replica-link ${base} ${pad} ${state}">${activeBg}${mark}<span class="${labelCls}">${esc(label)}</span>${chevron}</div>`;
}

function sidebarHtml() {
  const sections = SECTIONS.map((sec) => {
    const items = sec.items
      .map((it) => {
        const [key, ic, kind, children] = it;
        const route = routeFor(key);
        const active = currentRoute === route || currentRoute.startsWith(route + '/');
        if (kind === 'group') {
          const open = active || sec.id === 'analytics';            const kids = children
              .map((c) => {
                const r = route + routeFor(c[0]);
              const isA = currentRoute === r;
              return `<li class="list-none"><div role="button" tabindex="0" aria-current="${
                isA ? 'page' : 'false'
              }" data-route="${r}" class="replica-link group/link relative flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md pr-3 text-left transition-colors no-underline pl-9 ${
                isA ? 'text-white' : 'hover:bg-white/5'
              }">${
                isA ? '<span aria-hidden="true" class="absolute inset-0 rounded-md bg-white/10"></span>' : ''
              }<span class="relative z-10 shrink-0 [&>svg]:size-4 ${
                isA ? 'text-accent' : 'text-icon-muted group-hover/link:text-text-secondary'
              }">${icon(c[1])}</span><span class="relative z-10 truncate flex-1 text-left text-sm font-normal ${
                isA ? 'text-white' : 'text-text-secondary group-hover/link:text-white'
              }">${esc(sidebarTitle(c[0]))}</span></div></li>`;
            })
            .join('');
          return `<li class="list-none"><div class="flex flex-col gap-0.5" data-state="${open ? 'open' : 'closed'}">
            ${sidebarLink(route, { key, icon: ic }, active, true, open)}
            <ul class="flex flex-col gap-0.5">${kids}</ul>
          </div></li>`;
        }
        return `<li class="list-none">${sidebarLink(route, { key, icon: ic }, active, false)}</li>`;
      })
      .join('');
    return `<section class="flex flex-col gap-1">
      <div class="group/section-header flex min-h-7 w-full items-center gap-1 pr-1">
        <span class="replica-section-label min-w-0 flex-1 truncate px-2 text-sm font-bold uppercase text-text-muted group-hover/section-header:text-text-secondary">${esc(
          sectionLabel(sec.id)
        )}</span>
        <span class="ml-auto inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon-muted">${icon(
          'ChevronDown',
          'size-4'
        )}</span>
      </div>
      <ul class="flex flex-col gap-0.5">${items}</ul>
    </section>`;
  }).join('');

  return `<aside id="sidebar" class="sticky top-4 flex h-[calc(100svh-2rem)] min-h-0 w-60 shrink-0 flex-col self-start overflow-hidden rounded-xl bg-surface-secondary ${
    collapsed ? 'replica-collapsed' : ''
  }">
    <div aria-hidden="true" class="pointer-events-none absolute left-0 top-0 z-0 size-[340px] -translate-x-1/4 -translate-y-1/4" style="background:radial-gradient(ellipse 100% 100% at 0% 0%, rgba(153,111,255,0.16) 0%, rgba(153,111,255,0.06) 32%, transparent 72%)"></div>
    <div class="replica-top-meta relative z-10 flex w-full shrink-0 items-center justify-between p-4 text-sm">
      <span class="font-semibold text-white">1</span>
      <span class="font-medium tabular-nums text-text-muted">0</span>
    </div>
    <div class="relative z-10 w-full px-2 pt-3 pb-2">
      <button type="button" id="paletteBtn" class="flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg bg-background-secondary px-4 text-sm transition-colors hover:bg-background-tertiary">
        ${icon('Search', 'size-4 shrink-0 text-text-muted')}
        <span class="replica-search-text min-w-0 flex-1 truncate text-left text-text-muted">${esc(
          tr('sidebar.menuSearchPlaceholder')
        )}</span>
      </button>
    </div>

    <div class="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
      <div class="nav-scroll relative z-0 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overflow-x-hidden px-2 py-2">
        ${recentSectionHtml()}
        ${sections}
      </div>
      <div id="navFadeTop" aria-hidden="true" class="pointer-events-none absolute inset-x-0 top-0 z-10 hidden h-10 bg-linear-to-b from-surface-secondary to-transparent"></div>
    </div>

    <div class="relative z-10 mt-auto w-full shrink-0">
      <div class="group/profile flex w-full items-center gap-3 rounded-none rounded-b-xl px-4 py-3 text-left">
        <div class="replica-profile-text min-w-0 flex-1 leading-tight">
          <div class="truncate text-sm font-bold text-white">admin</div>
          <div class="truncate text-xs text-text-muted">10 lvl - 1</div>
        </div>
        <span class="inline-flex size-4 shrink-0 text-icon-muted">${icon('ChevronUp', 'size-4')}</span>
      </div>
    </div>
  </aside>`;
}

function pageHeader(title) {
  const pill =
    'inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-background-secondary px-3.5 text-sm font-semibold text-text-secondary transition-colors hover:bg-background-tertiary hover:text-white focus:outline-none';
  const kbd = 'rounded bg-white/5 px-1.5 py-0.5 text-xs font-bold text-text-muted';
  return `<div class="flex shrink-0 items-center gap-3">
    <button type="button" id="menuBtn" aria-label="${collapsed ? 'Показать меню' : 'Скрыть меню'}" class="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-background-secondary text-text-muted transition-colors hover:bg-background-tertiary hover:text-white focus:outline-none">${icon(
      'Menu',
      'size-4'
    )}</button>
    <h1 class="min-w-0 flex-1 truncate text-lg font-bold leading-tight text-white md:text-2xl lg:text-3xl">${esc(
      title
    )}</h1>
    <button type="button" id="globalSearchBtn" class="${pill}">${icon('Search', 'size-4')}<span>${esc(
      tr('common.search')
    )}</span><span class="${kbd}">Ctrl+E</span></button>
    <button type="button" id="countBtn" class="${pill}">${icon('Hashtag', 'size-4')}<span>${esc(
      tr('common.count')
    )}</span><span class="${kbd}">Ctrl+O</span></button>
  </div>`;
}

function card(inner, extra = '') {
  return `<div class="rounded-lg border border-border-elevated bg-background-secondary p-4 ${extra}">${inner}</div>`;
}

const btnGhost =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md px-3.5 text-sm font-bold uppercase transition-all duration-150 bg-transparent text-white hover:bg-white/5 active:bg-white/10 focus:outline-none';
const btnPrimary =
  'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md px-3.5 text-sm font-bold uppercase transition-all duration-150 bg-accent text-white hover:bg-accent/90 active:bg-accent/80 focus:outline-none';

const inputField =
  'group relative flex w-full min-w-0 cursor-text items-center gap-3 pl-3.5 h-9 rounded-md bg-control ring-1 ring-inset ring-transparent transition-all duration-150 hover:bg-white/8 focus-within:bg-white/8 focus-within:ring-white/20 pr-3.5';
const inputEl =
  'min-w-0 flex-1 truncate bg-transparent text-sm font-medium text-white placeholder:text-white/50 focus:outline-none';

function searchBar(placeholder) {
  return `<div class="${inputField}">${icon('Search', 'shrink-0 text-white/35 transition-colors group-focus-within:text-white/50 group-hover:text-white/50 [&>svg]:size-4')}<input class="${inputEl}" placeholder="${esc(
    placeholder || LABELS.search
  )}" aria-label="${esc(tr('common.search'))}" /></div>`;
}

const COLUMN_DENY =
  /placeholder|search|filter|found|alllevels|title|description|results|nodata|subtitle|hint|empty|sort|apply|reset|clear|export|import|create|update|delete|copy|save|cancel|close|open|view|manage|refresh|back|next|previous|message|confirm|success|error|option|select|toggle|action/i;
const LOOKS_LIKE_COLUMN =
  /^(id|.*ids?|name|.*name|login|email|phone|ip|hwid|rgsc|social|date|.*at|.*time|time|status|type|level|count|total|balance|money|donate|price|amount|reason|server|admin|player|account|leader|owner|online|members|vip|gender|platform|version|start|end|duration|position|serial|plate|model|reward|points|result)$/i;

function tableColumns(routeCfg) {
  const nsName = routeCfg.ns;
  const nsObj = tr(nsName) || tr(`settings.${nsName}`) || tr(`statistics.${nsName}`);
  if (nsObj && typeof nsObj === 'object' && nsObj.table && typeof nsObj.table === 'object') {
    const entries = Object.entries(nsObj.table).filter(([kk, vv]) => isStr(vv) && kk !== 'noData');
    if (entries.length) return entries;
  }
  const deny = ['logs', 'pageTitles', 'navigation', 'sidebar', 'common', 'auth', 'errors', 'validation'];
  if (nsObj && typeof nsObj === 'object' && routeCfg.kind === 'table' && !deny.includes(nsName)) {
    const entries = Object.entries(nsObj).filter(
      ([kk, vv]) => isStr(vv) && vv.length < 46 && !COLUMN_DENY.test(kk) && !COLUMN_DENY.test(String(vv))
    );
    const strong = entries.filter(([kk]) => LOOKS_LIKE_COLUMN.test(kk));
    const picked = [...strong, ...entries.filter(([kk]) => !LOOKS_LIKE_COLUMN.test(kk))].slice(0, 7);
    if (picked.length >= 3) return picked;
  }
  return [
    ['id', LABELS.id],
    ['createdAt', LABELS.date],
    ['accountName', LABELS.player],
    ['admin', LABELS.admin],
    ['serverId', LABELS.server],
    ['banReason', LABELS.desc],
    ['status', LABELS.status],
  ];
}

function renderTablePage(cfg) {
  const title = titleOf(cfg.key);
  const nsObj = tr(cfg.ns) || tr(`settings.${cfg.ns}`) || tr(`statistics.${cfg.ns}`);
  const desc = nsObj && isStr(nsObj.description) ? nsObj.description : '';
  const cols = tableColumns(cfg);
  const rowCount = 9;
  let rows = '';
  for (let i = 0; i < rowCount; i++) {
    const tds = cols
      .map(([ck, cv]) => {
        let v = mockValue(ck, i);
        if (ck === 'status') v = i % 3 === 0 ? LABELS.inactive : LABELS.active;
        const chip = /status|permanent|active/i.test(ck);
        const cell = chip
          ? `<span class="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors border-transparent ${
              String(v) === LABELS.active || String(v) === LABELS.enabled
                ? 'bg-success/10 text-success'
                : 'bg-white/10 text-white'
            }">${esc(v)}</span>`
          : esc(v);
        return `<td class="px-3.5 py-2.5 border-b border-border text-sm text-text-secondary whitespace-nowrap">${cell}</td>`;
      })
      .join('');
    rows += `<tr class="transition-colors hover:bg-white/5">${tds}</tr>`;
  }

  const heads = cols
    .map(
      ([, cv]) =>
        `<th class="px-3.5 py-2.5 text-left text-xs font-bold uppercase text-text-muted border-b border-border whitespace-nowrap">${esc(
          cv
        )}</th>`
    )
    .join('');

  return `${pageHeader(title, desc, LABELS.allServers)}
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
      <div class="flex shrink-0 flex-wrap items-center gap-2 p-3">
        <div class="min-w-0 flex-1 max-w-sm">${searchBar()}</div>
        <button type="button" class="${btnGhost}">${icon('Filter', 'size-4')}<span class="hidden sm:inline">${esc(
          LABELS.filters
        )}</span></button>
        <button type="button" class="${btnGhost}">${icon('ArrowToBottom', 'size-4')}<span class="hidden sm:inline">${esc(
          LABELS.export
        )}</span></button>
        <button type="button" class="${btnPrimary}">${icon('Plus', 'size-4')}<span class="hidden sm:inline">${esc(
          LABELS.create
        )}</span></button>
      </div>
      <div class="tbl-scroll min-h-0 flex-1 overflow-auto">
        <table class="w-full border-collapse">
          <thead class="sticky top-0 z-10 bg-background-secondary"><tr>${heads}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-3 border-t border-border px-3.5 py-2.5 text-xs text-text-muted">
        <span>${rowCount * 5} ${esc(LABELS.records)}</span>
        <span class="ml-auto"></span>
        <button type="button" class="${btnGhost} !h-7 !px-2.5 !text-xs">${esc(tr('common.previous'))}</button>
        <span class="font-bold text-white">1</span>
        <span>${esc(LABELS.of)} 12</span>
        <button type="button" class="${btnGhost} !h-7 !px-2.5 !text-xs">${esc(tr('common.next'))}</button>
      </div>
    </div>`;
}

function areaChart(values, colorVar) {
  const w = 600;
  const h = 170;
  const max = Math.max(...values) * 1.15;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - (v / max) * (h - 14);
    return [x, y];
  });
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${w},${h} L0,${h} Z`;
  const grid = [0.25, 0.5, 0.75, 1]
    .map((f) => `<line x1="0" y1="${(h * f).toFixed(0)}" x2="${w}" y2="${(h * f).toFixed(0)}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>`)
    .join('');
  const id = 'grad' + Math.random().toString(36).slice(2, 7);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="h-44 w-full">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(${colorVar})" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="var(${colorVar})" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}
    <path d="${area}" fill="url(#${id})"/>
    <path d="${line}" fill="none" stroke="var(${colorVar})" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts
      .map(
        ([x, y]) =>
          `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="var(${colorVar})" stroke="#181818" stroke-width="2"/>`
      )
      .join('')}
  </svg>`;
}

function barRow(label, value, max, colorVar) {
  const pct = Math.max(4, Math.round((value / max) * 100));
  return `<div class="flex items-center gap-3 py-1.5">
    <span class="min-w-0 w-40 truncate text-sm text-text-secondary">${esc(label)}</span>
    <span class="h-2 flex-1 rounded-full bg-white/5"><span class="block h-2 rounded-full" style="width:${pct}%;background:var(${colorVar})"></span></span>
    <span class="w-12 text-right text-sm font-bold tabular-nums text-white">${value}</span>
  </div>`;
}

function miniStat(label, value) {
  return card(`<div class="text-xs font-bold uppercase text-text-muted">${esc(label)}</div>
    <div class="mt-3 text-2xl font-bold text-white tabular-nums">${esc(value)}</div>`);
}

function renderDashboard() {
  const d = tr('dashboard') || {};
  const reports = d.reportsStatistics || {};
  const online = d.accountsOnline || {};
  const admins = d.adminsData || {};
  const mine = d.myStats || {};
  const filters = [
    [online.filterAll || 'Все', true],
    [online.filterOnline || 'Онлайн', false],
    [online.filterAll || 'Все', true],
    [online.regularAdmins || 'Общие', false],
    ['MCL', false],
    ['CheatHunter', false],
    ['PR', false],
  ];
  const pill = (label, on) =>
    `<button type="button" class="inline-flex h-8 items-center rounded-md px-3 text-xs font-bold ${
      on ? 'bg-accent text-white' : 'bg-white/5 text-text-secondary'
    }">${esc(label)}</button>`;

  return `${pageHeader(titleOf('dashboard'))}
  <div class="grid gap-3 md:grid-cols-2">
    ${card(`<div class="text-sm font-bold text-white">${esc(reports.title || 'Репорты')}</div>
      <div class="mt-4 flex items-end gap-3 text-3xl font-bold tabular-nums text-white"><span>0</span><span class="font-medium text-text-muted">/</span><span>0</span><span class="font-medium text-text-muted">/</span><span>0</span></div>
      <div class="mt-2 text-xs text-text-muted">${esc(reports.description || 'новые / в работе / модерация')}</div>`)}
    ${card(`<div class="text-sm font-bold text-white">${esc(admins.title || 'Администраторы')}</div>
      <div class="mt-4 text-3xl font-bold tabular-nums text-white">0</div>
      <div class="mt-2 text-xs text-text-muted">${esc(admins.description || 'администраторов онлайн')}</div>`)}
  </div>
  <div class="text-xs font-bold uppercase tracking-wide text-text-muted">${esc(mine.title || 'Мои показатели сегодня')}</div>
  <div class="grid gap-3 md:grid-cols-3">
    ${miniStat(mine.description || 'Закрытых репортов за сегодня', '0')}
    ${miniStat(mine.avgResponseTime || 'Среднее время ответа', '—')}
    ${miniStat(mine.skippedReports || 'Скипнутые репорты', '0')}
    ${miniStat(mine.onlineTime || 'Онлайн за сегодня', '0:00')}
    ${miniStat(mine.penaltyPoints || 'Штрафные баллы', '0')}
    ${miniStat(mine.absenceToday || 'Отпуск сегодня', mine.offAbsence || 'Нет')}
  </div>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
    <div class="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-4">
      <span class="mr-2 text-xs font-bold uppercase text-text-muted">${esc(online.title || 'Список администраторов')}</span>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3">
      ${filters.map(([label, on]) => pill(label, on)).join('')}
      <span class="ml-auto text-xs text-text-muted">${esc(online.levels || 'Уровень')}</span>
      <span class="text-xs text-text-muted">${esc(online.allLevels || 'Все уровни')}</span>
    </div>
    <div class="grid shrink-0 grid-cols-5 gap-3 border-b border-border px-4 pb-2 text-xs font-bold text-text-secondary">
      <span>${esc(online.admin || 'Администратор')}</span>
      <span>${esc(online.level || 'Уровень')}</span>
      <span>${esc(online.reports || 'Репорты')}</span>
      <span>${esc(online.dayOnline || 'Дневной онлайн')}</span>
      <span>${esc(online.otherAccountsOnline || 'Другой онлайн')}</span>
    </div>
    <div class="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-16 text-center">
      ${icon('Group', 'size-8 text-icon-muted')}
      <div class="text-sm font-bold text-white">${esc(online.noAdmins || 'Нет администраторов')}</div>
      <div class="text-xs text-text-muted">${esc(online.emptyDescription || 'Список администраторов пуст.')}</div>
    </div>
  </div>`;
}

function renderStats(cfg) {
  const nsName = cfg.parent === 'statistics' || !cfg.parent ? 'statistics' : 'statistics';
  const sub = tr(`statistics.${cfg.key}`);
  const pick = (obj, keys, fb) => {
    for (const kk of keys) if (obj && isStr(obj[kk])) return obj[kk];
    return fb;
  };
  const o = sub && typeof sub === 'object' ? sub : {};
  const metrics = [
    [pick(o, ['avgResponseTime'], LABELS.records), '4m 12s', '--chart-1'],
    [pick(o, ['activeAdmins'], LABELS.level), '21', '--chart-2'],
    [pick(o, ['totalReports', 'all'], LABELS.all), '1 284', '--chart-4'],
    [pick(o, ['skippedReports', 'skipped'], LABELS.noData), '37', '--chart-3'],
  ];
  const bars = [64, 48, 71, 55, 88, 62, 79];
  return `${pageHeader(titleOf(cfg.key), pick(o, ['emptyNoDataDescription'], ''), LABELS.month)}
  <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
    ${metrics
      .map(
        ([l, v, c], idx) =>
          card(`<div class="text-xs font-bold uppercase text-text-muted">${esc(l)}</div>
        <div class="mt-2 text-2xl font-bold text-white tabular-nums">${esc(v)}</div>
        <div class="mt-3">${areaChart(
          bars.map((b, i) => b * (idx % 2 ? 0.7 : 1) + rnd(i + idx * 5) * 18),
          c
        )}</div>`)
      )
      .join('')}
  </div>
  <div class="grid gap-3 md:grid-cols-2">
    ${card(`<div class="text-xs font-bold uppercase text-text-muted">${esc(
      tr('statistics.reports.adminsStatistics') || LABELS.admin
    )}</div>
      <div class="mt-2">
        ${['Administrator', 'moderator1', 'Steve_Rogers', 'Nikita_Volkov', 'helper2', 'Kate_Wilson']
          .map((n, i) => barRow(n, 20 + Math.round(rnd(i + 11) * 130), 150, '--chart-1'))
          .join('')}
      </div>`)}
    ${card(`<div class="text-xs font-bold uppercase text-text-muted">${esc(
      tr('statistics.reports.reportsStatistics') || LABELS.all
    )}</div>
      <div class="mt-3">${areaChart([38, 44, 39, 57, 52, 66, 61], '--chart-4')}</div>`)}
  </div>`;
}

function renderSettings(cfg) {
  const ss = tr('settings.serverSettings') || {};
  const skip = new Set([
    'searchPlaceholder', 'noResults', 'tryDifferentSearch', 'myServer', 'allServers', 'unsavedChanges',
    'saveChanges', 'saving', 'changesSaved', 'saveError', 'confirmMassEdit', 'confirmMassEditDescription',
    'massUpdateSuccess', 'massUpdatePartial',
  ]);
  const rows = Object.entries(ss)
    .filter(([kk, vv]) => isStr(vv) && !skip.has(kk) && vv.length < 64)
    .slice(0, 12);

  return `${pageHeader(titleOf(cfg.key), tr('settings.serverSettings.searchPlaceholder') || '')}
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
    <div class="flex shrink-0 flex-wrap items-center gap-2 p-3">
      <div class="min-w-0 flex-1 max-w-sm">${searchBar(tr('settings.serverSettings.searchPlaceholder'))}</div>
      <span class="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors border-transparent bg-error/10 text-error">
        ${esc((tr('settings.serverSettings.unsavedChanges') || 'Unsaved ({{count}})').replace('{{count}}', '3'))}
      </span>
      <button type="button" class="${btnPrimary}">${icon('Save', 'size-4')}<span class="hidden sm:inline">${esc(
    tr('settings.serverSettings.saveChanges') || LABELS.save
  )}</span></button>
    </div>
    <div class="tbl-scroll min-h-0 flex-1 overflow-auto">
      ${rows
        .map(
          ([kk, vv], i) => `<div class="group flex h-11 w-full items-center gap-3 border-t border-border px-3.5 text-left text-sm transition-colors first:border-t-0 hover:bg-white/5">
            <span class="min-w-0 flex-1 truncate font-bold text-white" title="${esc(kk)}">${esc(vv)}</span>
            <span class="shrink-0 text-xs font-medium uppercase text-text-muted">${i % 3 === 0 ? LABELS.disabled : LABELS.enabled}</span>
            <span class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors" style="background:${
              i % 3 === 0 ? 'rgba(255,255,255,0.12)' : 'var(--color-accent)'
            }">
              <span class="absolute size-4 rounded-full bg-white transition-all" style="left:${i % 3 === 0 ? '2px' : '18px'}"></span>
            </span>
          </div>`
        )
        .join('')}
    </div>
  </div>`;
}

function renderRights() {
  const rl = tr('rightLabels') || tr('settings.rightLabels') || {};
  const labels = isStr(rl) ? [] : Object.values(rl).filter(isStr).slice(0, 24);
  const rights = labels.length
    ? labels
    : ['settingsRights', 'users', 'accounts', 'logsBans', 'logsMoney', 'fractions', 'reportsView', 'sqlQuery', 'statisticsReportsServer'];
  const admins = [
    { login: 'admin', level: 10, count: rights.length },
    { login: 'moderator1', level: 3, count: 12 },
    { login: 'helper2', level: 1, count: 5 },
    { login: 'Steve_Rogers', level: 7, count: 48 },
  ];
  return `${pageHeader(titleOf('rightsOverride'), isStr(tr('settings.rights')) ? tr('settings.rights') : '')}
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
    <div class="flex shrink-0 flex-wrap items-center gap-2 p-3">
      <div class="min-w-0 flex-1 max-w-sm">${searchBar()}</div>
      <button type="button" class="${btnGhost}">${icon('Filter', 'size-4')}<span class="hidden sm:inline">${esc(
    LABELS.filters
  )}</span></button>
    </div>
    <div class="tbl-scroll min-h-0 flex-1 overflow-auto">
      ${admins
        .map(
          (a, i) => `<div class="border-t border-border px-3.5 py-3 first:border-t-0 transition-colors hover:bg-white/5">
            <div class="flex items-center gap-3">
              <div class="relative flex size-8 shrink-0 overflow-hidden rounded-lg bg-white/10">
                <div class="flex size-full items-center justify-center rounded-lg bg-accent/20 text-xs font-bold text-accent uppercase">${esc(
                  a.login.slice(0, 2)
                )}</div>
              </div>
              <span class="min-w-0 flex-1 truncate text-sm font-bold text-white">${esc(a.login)}</span>
              <span class="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors border-transparent bg-white/10 text-white">${esc(
                LABELS.level
              )} ${a.level}</span>
              <span class="text-xs text-text-muted">${a.count}</span>
              <button type="button" class="${btnGhost} !h-7 !px-2.5 !text-xs">${esc(tr('common.edit'))}</button>
            </div>
            <div class="mt-2 flex flex-wrap gap-1.5 pl-11">
              ${rights
                .slice(i * 3, i * 3 + 7)
                .map(
                  (r) => `<span class="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors border-border-elevated text-white">${esc(
                    r
                  )}</span>`
                )
                .join('')}
            </div>
          </div>`
        )
        .join('')}
    </div>
  </div>`;
}

function renderConsole() {
  const term = tr('console.terminal') || {};
  const cols = ['Сервер', 'Администратор', 'Команда', 'Аргументы', 'Дата'];
  const modeOn =
    'inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-accent px-3 text-sm font-semibold text-white';
  const modeOff =
    'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-white/5 px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-white/10 hover:text-white';
  return `${pageHeader(titleOf('console'))}
  <div class="flex min-h-0 flex-1 flex-col gap-3">
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-[#0a0a0a]">
      <div class="shrink-0 px-4 pt-4 font-mono text-sm leading-6" style="color:#3dd68c">
        <div>${esc(term.title || 'Lumiera RP Admin Console v1.0.0')}</div>
        <div>${esc(term.helpText || 'Введите "help" для списка доступных команд')}</div>
        <div>admin[1-9]&gt;</div>
      </div>
      <div class="min-h-0 flex-1"></div>
      <div class="flex shrink-0 items-center gap-2 border-t border-white/5 bg-white/3 px-3 py-2.5">
        <button type="button" class="${modeOn}">${esc(term.modeCommands || 'Команды')}</button>
        <button type="button" class="${modeOff}">${esc(term.modeRaw || 'Raw')}</button>
        <button type="button" class="${modeOff}">1 ${icon('ChevronDown', 'size-3')}</button>
      </div>
    </div>
    <div class="shrink-0">
      <button type="button" class="${modeOff}">${icon('Filter', 'size-4')}<span>Фильтры</span></button>
    </div>
    <div class="grid shrink-0 grid-cols-5 items-center gap-3 rounded-lg border border-border bg-background-secondary px-4 py-3 text-sm text-text-muted">
      ${cols
        .map(
          (c, i) =>
            `<span class="${i === cols.length - 1 ? 'inline-flex items-center justify-self-end gap-1' : ''}">${esc(c)}${
              i === cols.length - 1 ? icon('ChevronDown', 'size-3') : ''
            }</span>`
        )
        .join('')}
    </div>
    <div class="flex shrink-0 flex-col items-center justify-center gap-2 py-4 text-center">
      ${icon('Play', 'size-5 text-icon-muted')}
      <div class="text-sm text-text-secondary">Нет данных для отображения</div>
    </div>
  </div>`;
}

function renderSql() {
  const ns = tr('sqlConsole') || {};
  const sqlOn =
    'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-accent px-3 text-sm font-semibold text-white';
  const sqlOff =
    'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-white/10 bg-white/5 text-sm font-medium text-white';
  return `${pageHeader(titleOf('sqlConsole'))}
  <div class="flex min-h-0 flex-1 flex-col gap-3">
    <div class="flex shrink-0 items-center gap-2">
      <span class="inline-flex h-8 items-center rounded-md border border-white/10 bg-white/5 px-3 text-sm font-medium text-white">Query 1</span>
      <button type="button" class="${sqlOff} w-8" aria-label="${esc(ns.newTab || 'Новая вкладка')}">+</button>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-2">
      <button type="button" class="${sqlOn}">MySQL</button>
      <button type="button" class="${sqlOff} px-3">ClickHouse</button>
      <button type="button" class="${sqlOff} px-3">${esc(ns.selectServer || 'Выберите сервер')} ${icon('ChevronDown', 'size-3')}</button>
      <button type="button" class="${sqlOff} px-3"><span class="size-2 rounded-full bg-emerald-400"></span>ADMIN ${icon('ChevronDown', 'size-3')}</button>
      <button type="button" class="${sqlOff} ml-auto px-3">${icon('Play', 'size-3.5')}<span>${esc(ns.execute || 'Выполнить')}</span><span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">Ctrl+Enter</span></button>
    </div>
    <div class="flex h-24 shrink-0 overflow-hidden rounded-lg border border-border bg-[#0a0a0a] font-mono text-sm">
      <div class="w-10 shrink-0 select-none border-r border-white/5 py-3 text-center text-xs text-text-muted">1</div>
      <pre class="min-w-0 flex-1 overflow-auto px-3 py-3 text-text-secondary">SELECT * FROM users LIMIT 10</pre>
    </div>
    <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-background-secondary px-4 text-center">
      ${icon('Play', 'size-6 text-icon-muted')}
      <div class="max-w-xs text-sm font-semibold text-white">${esc(ns.noResults || 'Выполните SQL-запрос для отображения результатов')}</div>
      <div class="max-w-sm text-xs text-text-muted">${esc(ns.noResultsDescription || 'Напишите запрос в редакторе и нажмите «Выполнить».')}</div>
    </div>
  </div>`;
}

function renderCards(cfg) {
  const ns = tr(cfg.ns) || tr(`settings.${cfg.ns}`) || {};
  const sub = cfg.key !== cfg.ns && tr(cfg.key);
  const obj = sub && typeof sub === 'object' ? sub : ns && typeof ns === 'object' ? ns : {};
  const items = Object.entries(obj)
    .filter(([kk, vv]) => isStr(vv) && vv.length < 90 && !/placeholder|noResults|noData/i.test(kk))
    .slice(0, 8);
  const fallback = [
    [titleOf(cfg.key), tr('common.noData')],
  ];
  const list = items.length ? items : fallback;
  return `${pageHeader(titleOf(cfg.key), isStr(ns.description) ? ns.description : '')}
  <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
    ${list
      .map(
        ([kk, vv]) => card(`<div class="flex items-start gap-3">
          <div class="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">${icon(
            'File',
            'size-4'
          )}</div>
          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-bold text-white">${esc(vv)}</div>
            <div class="mt-1 line-clamp-2 text-xs text-text-muted">${esc(
              isStr(ns.description) ? ns.description : LABELS.noData
            )}</div>
          </div>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <button type="button" class="${btnGhost} !h-7 !px-2.5 !text-xs">${esc(tr('common.edit'))}</button>
          <button type="button" class="${btnGhost} !h-7 !px-2.5 !text-xs">${esc(tr('common.openInNewTab'))}</button>
        </div>`)
      )
      .join('')}
  </div>`;
}

const CMD_ARGS = {
  gh: 'playerId', getcar: 'carId', delveh: 'vehicleId', a: 'text', asms: 'playerId, text',
  kick: 'playerId, reason', skick: 'playerId, reason', mute: 'playerId, minutes, reason',
  unmute: 'playerId', ban: 'playerId, reason', hardban: 'playerId, reason', unban: 'accountId',
  warn: 'playerId, reason', unwarn: 'playerId', hp: 'playerId, amount', spec: 'playerId',
  specoff: '', ajail: 'playerId, minutes, reason', setlevel: 'playerId, level',
  setname: 'playerId, name', giveitem: 'playerId, itemId, count', givemoney: 'playerId, amount',
  tpcar: 'vehicleId', incar: 'vehicleId', tp: 'playerId', repair: '', skin: 'id',
};
let CMD_CACHE = null;
function commandsData() {
  if (CMD_CACHE) return CMD_CACHE;
  const ns = tr('serverCommands') || {};
  CMD_CACHE = Object.entries(ns.commands || {}).map(([name, v], i) => ({
    name,
    desc: isStr(v) ? v : (v && (v.description || v.desc)) || '',
    args: (v && !isStr(v) && v.args) || CMD_ARGS[name] || '—',
    level: i < 12 ? 1 : (i % 9) + 1,
  }));
  return CMD_CACHE;
}
let cmdState = { q: '', level: 0 };

function cmdRowsHtml() {
  const q = cmdState.q.trim().toLowerCase();
  const rows = commandsData().filter(
    (c) =>
      (cmdState.level === 0 || c.level === cmdState.level) &&
      (!q || c.name.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q))
  );
  return {
    count: rows.length,
    html: rows
      .map(
        (c) => `<div class="cmd-row" data-level="${c.level}">
      <div class="flex min-w-0 items-center gap-3">
        <span class="cmd-lvl lvl-${c.level}">${c.level} M</span>
        <span class="min-w-0 truncate font-mono text-sm font-semibold text-white">/${esc(c.name)}</span>
      </div>
      <div class="min-w-0 truncate text-sm">${colorArgs(c.args)}</div>
      <div class="min-w-0 truncate text-sm text-text-muted">${esc(c.desc)}</div>
    </div>`
      )
      .join(''),
  };
}

const LVL_COLORS = ['#6aaf80', '#3b8cff', '#2fbf6a', '#e6b422', '#f07828', '#ee4d3c', '#a45ee0', '#1db89a', '#f5a020'];

function colorArgs(args) {
  if (!args || args === '—') return `<span class="text-text-muted">${esc(args || '—')}</span>`;
  return String(args)
    .split(',')
    .map((part) => `<span class="cmd-arg">${esc(part.trim())}</span>`)
    .join('<span class="text-white">, </span>');
}

function renderCommands(cfg) {
  const ns = tr('serverCommands') || {};
  const chips = Array.from({ length: 9 }, (_, idx) => {
    const lvl = idx + 1;
    const on = cmdState.level === lvl;
    return `<button type="button" data-level="${lvl}" class="cmd-chip ${on ? 'is-on' : ''}" style="--lvl-color:${LVL_COLORS[idx]}">${lvl} M</button>`;
  }).join('');
  const rows = cmdRowsHtml();
  return `${pageHeader(titleOf(cfg.key))}
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
      <div class="shrink-0 p-3">
        <div class="${inputField}">${icon('Search', 'shrink-0 text-white/35 transition-colors group-focus-within:text-white/50 group-hover:text-white/50 size-4')}<input id="cmdSearch" class="${inputEl}" placeholder="${esc(
    ns.searchPlaceholder || LABELS.search
  )}" value="${esc(cmdState.q)}" /><span class="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-xs font-bold text-text-muted">Ctrl+F</span></div>
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-2 px-3 pb-3">
        <button type="button" data-level="0" class="cmd-chip ${cmdState.level === 0 ? 'is-on' : ''}">${esc(
    ns.allLevels || LABELS.all
  )}</button>
        ${chips}
        <span class="ml-auto text-xs text-text-muted">${esc(ns.found || 'Найдено')}: <span id="cmdFound" class="font-bold text-white">${rows.count}</span></span>
      </div>
      <div class="cmd-head shrink-0 px-3 pb-2 text-sm font-medium text-text-muted">
        <span class="cmd-col-a">${esc(ns.command || 'Команда')}</span>
        <span class="cmd-col-b">${esc(ns.args || 'Аргументы')}</span>
        <span class="cmd-col-c">${esc(ns.description || 'Описание')}</span>
      </div>
      <div id="cmdList" class="tbl-scroll min-h-0 flex-1 overflow-auto p-3">${rows.html}</div>
    </div>`;
}

function wireCommands() {
  const pageEl = document.getElementById('page');
  if (!pageEl) return;
  const list = document.getElementById('cmdList');
  if (!list) return;
  const refresh = () => {
    const rows = cmdRowsHtml();
    list.innerHTML = rows.html;
    const found = document.getElementById('cmdFound');
    if (found) found.textContent = String(rows.count);
  };
  const search = document.getElementById('cmdSearch');
  if (search) {
    search.addEventListener('input', () => {
      cmdState.q = search.value;
      refresh();
    });
  }
  pageEl.querySelectorAll('.cmd-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      cmdState.level = Number(chip.dataset.level);
      pageEl.querySelectorAll('.cmd-chip').forEach((c) =>
        c.classList.toggle('is-on', Number(c.dataset.level) === cmdState.level)
      );
      refresh();
    });
  });
}

const LICENSE_ROWS = [
  ['Drive D', 'drived', '/givelic staticId drived'],
  ['Drive M', 'drivem', '/givelic staticId drivem'],
  ['CDL A', 'cdla', '/givelic staticId cdla'],
  ['CDL B', 'cdlb', '/givelic staticId cdlb'],
  ['FH', 'fh', '/givelic staticId fh'],
  ['HT', 'ht', '/givelic staticId ht'],
  ['CDWL', 'cdwl', '/givelic staticId cdwl'],
  ['Lawyer', 'lawyer', '/givelawyerLic staticId days'],
  ['Army', 'army', '/givearmyCertificate staticId'],
];
let hintTab = 'licenses';

function renderSkillHints() {
  const ns = tr('skillHints') || {};
  const tabs = ns.tabs || {};
  const table = ns.table || {};
  const tabDefs = [
    ['licenses', tabs.licenses || 'Лицензии'],
    ['skills', tabs.skills || 'Навыки'],
    ['jobs', tabs.jobs || 'Профессии'],
    ['university', tabs.university || 'Университет'],
  ];
  const licenses = ns.licenses || {};
  const names =
    hintTab === 'skills' ? ns.skillNames || {} : hintTab === 'jobs' ? ns.jobs || {} : hintTab === 'university' ? (ns.university && ns.university.faculties) || {} : null;
  const rows =
    hintTab === 'licenses'
      ? LICENSE_ROWS.map(([id, key, cmd]) => [id, licenses[key] || key, cmd])
      : Object.entries(names || {}).map(([key, label]) => [key, label, '—']);

  const tabOn =
    'inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-accent px-3 text-sm font-semibold text-white';
  const tabOff =
    'inline-flex h-8 cursor-pointer items-center justify-center rounded-md bg-white/5 px-3 text-sm font-medium text-text-secondary transition-colors hover:bg-white/10 hover:text-white';
  return `${pageHeader(titleOf('skillHints'))}
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
    <div class="shrink-0 p-3">
      <div class="${inputField}">${icon('Search', 'shrink-0 text-white/35 size-4')}<input class="${inputEl}" placeholder="${esc(
    ns.searchPlaceholder || LABELS.search
  )}" /><span class="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-xs font-bold text-text-muted">Ctrl+F</span></div>
    </div>
    <div class="flex shrink-0 flex-wrap items-center gap-2 px-3 pb-3">
      ${tabDefs
        .map(
          ([id, label]) =>
            `<button type="button" data-hint-tab="${id}" class="${hintTab === id ? tabOn : tabOff}">${esc(label)}</button>`
        )
        .join('')}
    </div>
    <div class="hint-grid shrink-0 border-b border-border px-4 pb-2 text-sm text-text-muted">
      <span>${esc(table.license || 'ID')}</span>
      <span>${esc(table.description || 'Описание')}</span>
      <span>${esc(table.command || 'Команда')}</span>
    </div>
    <div class="tbl-scroll min-h-0 flex-1 overflow-auto">
      ${rows
        .map(
          ([id, desc, cmd]) => `<div class="hint-grid border-b border-border px-4 py-3 text-sm">
            <span class="hint-id">${esc(id)}</span>
            <span class="text-white">${esc(desc)}</span>
            <span class="hint-cmd">${esc(cmd)}</span>
          </div>`
        )
        .join('')}
    </div>
  </div>`;
}

function wireSkillHints() {
  const pageEl = document.getElementById('page');
  if (!pageEl) return;
  pageEl.querySelectorAll('[data-hint-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hintTab = btn.dataset.hintTab;
      renderPage('/skill-hints');
    });
  });
}

function renderMap(cfg) {
  const ns = tr(cfg.ns);
  return `${pageHeader(titleOf(cfg.key), '')}
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary">
    <div class="flex shrink-0 items-center gap-2 border-b border-border p-3">
      <div class="min-w-0 flex-1 max-w-sm">${searchBar()}</div>
      <button type="button" class="${btnGhost}">${icon('RefreshCw', 'size-4')}</button>
    </div>
    <div class="relative flex min-h-[320px] flex-1 items-center justify-center overflow-hidden">
      <div class="absolute inset-0" style="${PATTERN}" aria-hidden="true"></div>
      <div class="relative z-10 flex flex-col items-center gap-2 text-center">
        ${icon('MapIcon', 'size-8 text-icon-muted')}
        <span class="text-sm font-bold text-white">${esc(titleOf(cfg.key))}</span>
        <span class="text-xs text-text-muted">${esc(isStr(ns) ? ns : LABELS.noData)}</span>
      </div>
    </div>
  </div>`;
}

function renderEmpty(cfg) {
  return `${pageHeader(titleOf(cfg.key), '')}
  <div class="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-border bg-background-secondary p-8 text-center">
    ${icon('Search', 'size-8 text-icon-muted')}
    <div class="text-sm font-bold text-white">${esc(LABELS.noResults)}</div>
    <div class="text-xs text-text-muted">${esc(LABELS.noResultsDesc)}</div>
    <button type="button" class="${btnGhost}">${esc(LABELS.clearFilters)}</button>
  </div>`;
}

function renderPage(route) {
  const cfg = ROUTES.get(route);
  const page = document.getElementById('page');
  if (!cfg) {
    page.innerHTML = `${pageHeader(tr('sidebar.navigationPaletteEmptyTitle') || '404', '')}${renderEmpty({
      key: 'unknownPage',
    })}`;
    return;
  }
  let html = '';
  switch (cfg.kind) {
    case 'dashboard': html = renderDashboard(); break;
    case 'liveAdmin': html = renderLiveAdmin(); break;
    case 'stats': html = renderStats(cfg); break;
    case 'settings': html = renderSettings(cfg); break;
    case 'rights': html = renderRights(); break;
    case 'console': html = renderConsole(); break;
    case 'sql': html = renderSql(); break;
    case 'cards': html = cfg.key === 'skillHints' ? renderSkillHints() : renderCards(cfg); break;
    case 'map': html = renderMap(cfg); break;
    case 'commands': html = renderCommands(cfg); break;
    case 'table': html = renderTablePage(cfg); break;
    default: html = renderEmpty(cfg);
  }
  page.innerHTML = html;
  if (cfg.kind === 'commands') wireCommands();
  if (cfg.kind === 'liveAdmin') wireLiveAdmin();
  if (cfg.key === 'skillHints') wireSkillHints();
}

function openPalette() {
  if (document.getElementById('palette')) return;
  const entries = [];
  for (const sec of SECTIONS) {
    for (const it of sec.items) {
      entries.push([routeFor(it[0]), titleOf(it[0]), it[1], sectionLabel(sec.id)]);
      if (it[3]) for (const c of it[3]) entries.push([routeFor(c[0], routeFor(it[0])), titleOf(c[0]), c[1], titleOf(it[0])]);
    }
  }
  const wrap = document.createElement('div');
  wrap.id = 'palette';
  wrap.innerHTML = `<div class="pointer-events-none fixed inset-0" style="z-index:80">
    <div class="pointer-events-none absolute inset-0 bg-surface/90 backdrop-blur-sm" data-close="1"></div>
    <div class="pointer-events-none absolute inset-0 flex min-h-0 items-center justify-center md:p-4">
      <div class="pointer-events-auto relative flex h-dvh max-h-full w-full min-h-0 flex-col overflow-hidden bg-[#121212] md:h-auto md:max-h-[85vh] md:rounded-xl md:border md:border-border md:bg-[#111]" style="width:min(620px,100%)">
        <div class="flex shrink-0 items-start justify-between gap-4 p-4">
          <div>
            <h2 class="text-lg font-bold text-white md:text-xl">${esc(tr('sidebar.navigationPaletteTitle'))}</h2>
            <p class="text-xs text-text-muted">${esc(tr('sidebar.navigationPaletteHint'))}</p>
          </div>
          <button type="button" data-close="1" aria-label="${esc(tr('common.close'))}" class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-transparent text-white/35 transition-all duration-150 hover:bg-white/10 hover:text-white/70">${icon(
    'X',
    'size-4'
  )}</button>
        </div>
        <div class="shrink-0 px-4 pb-3">
          <div class="${inputField}">${icon('Search', 'shrink-0 text-white/35 [&>svg]:size-4')}<input id="paletteInput" class="${inputEl}" placeholder="${esc(
    tr('sidebar.menuSearchPlaceholder')
  )}" /></div>
        </div>
        <div class="tbl-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <div id="paletteList" class="flex flex-col gap-0.5"></div>
        </div>
      </div>
    </div>
  </div>`;
  document.body.appendChild(wrap);

  const list = wrap.querySelector('#paletteList');
  const draw = (q) => {
    const filtered = entries.filter(([, label, , group]) =>
      (label + ' ' + group).toLowerCase().includes(q.toLowerCase())
    );
    list.innerHTML = filtered.length
      ? filtered
          .slice(0, 60)
          .map(
            ([r, label, ic, group]) => `<div role="button" tabindex="0" data-route="${r}" class="group/link relative flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-3 transition-colors hover:bg-white/5">
              <span class="relative z-10 shrink-0 [&>svg]:size-4 text-icon-muted group-hover/link:text-text-secondary">${icon(
                ic
              )}</span>
              <span class="relative z-10 min-w-0 flex-1 truncate text-left text-sm font-medium text-white/80 group-hover/link:text-white">${esc(
                label
              )}</span>
              <span class="text-xs text-text-muted">${esc(group)}</span>
            </div>`
          )
          .join('')
      : `<div class="px-3 py-6 text-center">
            <div class="text-sm font-bold text-white">${esc(tr('sidebar.navigationPaletteEmptyTitle'))}</div>
            <div class="mt-1 text-xs text-text-muted">${esc(tr('sidebar.navigationPaletteEmptyDescription'))}</div>
         </div>`;
  };
  draw('');
  const input = wrap.querySelector('#paletteInput');
  input.addEventListener('input', () => draw(input.value));
  input.focus();
  wrap.addEventListener('click', (e) => {
    const routeEl = e.target.closest('[data-route]');
    if (routeEl) { closePalette(); navigate(routeEl.dataset.route); return; }
    if (e.target.closest('[data-close]')) closePalette();
  });
}
function closePalette() {
  const el = document.getElementById('palette');
  if (el) el.remove();
}

function wireShell() {
  document.getElementById('page')?.addEventListener('click', () => {});
  root.addEventListener('click', (e) => {
    const routeEl = e.target.closest('[data-route]');
    if (routeEl && root.contains(routeEl)) {
      e.preventDefault();
      navigate(routeEl.dataset.route);
      return;
    }
    if (e.target.closest('#collapseBtn') || e.target.closest('#menuBtn')) {
      collapsed = !collapsed;
      const sb = document.getElementById('sidebar');
      if (sb) sb.classList.toggle('replica-collapsed', collapsed);
      return;
    }
    if (e.target.closest('#paletteBtn')) { openPalette(); return; }
    if (e.target.closest('#logoutBtn')) {
      signOut(auth).catch((error) => {
        console.error('[Lumiera RP] Firebase logout failed:', error);
      });
      return;
    }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const routeEl = e.target.closest('[data-route]');
    if (routeEl) { e.preventDefault(); navigate(routeEl.dataset.route); }
  });
}

function showApp() {
  stopLogoPour();
  stopPatternFill();
  currentRoute = (location.hash || '').replace(/^#/, '') || '/dashboard';
  if (!ROUTES.has(currentRoute)) currentRoute = '/dashboard';
  root.innerHTML = `
    <div class="relative min-h-svh w-full bg-surface text-text">
      <div class="pointer-events-none absolute inset-x-0 top-0 h-svh overflow-hidden" aria-hidden="true">
        <div class="absolute inset-0" style="${PATTERN}"></div>
        <div class="absolute inset-0 bg-linear-to-b from-transparent via-surface/80 to-surface"></div>
      </div>
      <div class="relative z-10 flex min-h-svh w-full gap-2 p-3 md:gap-4 md:p-4 md:items-stretch">
        ${sidebarHtml()}
        <div class="flex min-h-0 min-w-0 flex-1 flex-col">
          <div id="page" class="mx-auto flex w-full min-h-0 flex-1 flex-col gap-3 pt-0 md:gap-6 md:pt-6 max-w-[1440px]"></div>
        </div>
      </div>
    </div>`;
  renderPage(currentRoute);
  wireNavFade();
}

function wireNavFade() {
  const scroller = document.querySelector('#sidebar .nav-scroll');
  const top = document.getElementById('navFadeTop');
  if (!scroller || !top) return;
  const update = () => top.classList.toggle('hidden', scroller.scrollTop <= 1);
  scroller.addEventListener('scroll', update, { passive: true });
  update();
}

function navigate(route) {
  if (!ROUTES.has(route)) return;
  currentRoute = route;
  pushRecent(route);
  location.hash = route;
  const sb = document.getElementById('sidebar');
  if (sb) {
    const tmp = document.createElement('div');
    tmp.innerHTML = sidebarHtml();
    sb.replaceWith(tmp.firstElementChild);
  }
  renderPage(route);
  wireNavFade();
}

let pourFrame = 0;

function pourPath(phase, t) {
  const steps = 24;
  let d = 'M-50 87';
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * 220 - 50;
    const y = 58 + Math.sin(x * 0.016 + t + phase) * 10;
    d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d} L170 87 Z`;
}

function stopLogoPour() {
  if (pourFrame) cancelAnimationFrame(pourFrame);
  pourFrame = 0;
}

function startLogoPour() {
  stopLogoPour();
  const waves = root.querySelectorAll('svg.overflow-visible > g > path');
  if (waves.length < 2) return;
  let frame = 0;
  const tick = () => {
    const t = frame * 0.009;
    waves[0].setAttribute('d', pourPath(0, t));
    waves[1].setAttribute('d', pourPath(Math.PI * 0.6, t));
    frame += 1;
    pourFrame = requestAnimationFrame(tick);
  };
  pourFrame = requestAnimationFrame(tick);
}

const TILE_W = 49;
const TILE_H = 64;
const TILE_HTML = `<svg viewBox="0 0 22 16" class="pointer-events-none transition-opacity ease-out absolute text-white" aria-hidden="true" style="width:22px;height:16px;opacity:0.025;transition-duration:320ms;left:0;top:0"><path d="M11 0L14 5L22 8L14 11L11 16L8 11L0 8L8 5L11 0Z" fill="currentColor"></path></svg><svg viewBox="27 32 22 16" class="pointer-events-none transition-opacity ease-out absolute text-white" aria-hidden="true" style="width:22px;height:16px;opacity:0.02;transition-duration:320ms;left:27px;top:32px"><path d="M38 32L41 37L49 40L41 43L38 48L35 43L27 40L35 37L38 32Z" fill="currentColor"></path></svg>`;
let patternObserver = null;

function stopPatternFill() {
  if (patternObserver) patternObserver.disconnect();
  patternObserver = null;
}

function fillLoginPattern() {
  stopPatternFill();
  const host = root.querySelector('.absolute.inset-0.overflow-hidden');
  const grid = host && host.querySelector(':scope > .grid');
  if (!host || !grid) return;

  const layout = () => {
    const { width, height } = host.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    const cols = Math.max(1, Math.ceil(width / TILE_W));
    const rows = Math.max(1, Math.ceil(height / TILE_H));
    if (grid.dataset.cols === String(cols) && grid.dataset.rows === String(rows)) return;
    grid.dataset.cols = String(cols);
    grid.dataset.rows = String(rows);
    grid.style.width = `${cols * TILE_W}px`;
    grid.style.height = `${rows * TILE_H}px`;
    grid.style.gridTemplateColumns = `repeat(${cols}, ${TILE_W}px)`;
    grid.style.gridAutoRows = `${TILE_H}px`;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < cols * rows; i++) {
      const cell = document.createElement('div');
      cell.className = 'relative';
      cell.style.width = `${TILE_W}px`;
      cell.style.height = `${TILE_H}px`;
      cell.innerHTML = TILE_HTML;
      frag.appendChild(cell);
    }
    grid.replaceChildren(frag);
  };

  layout();
  patternObserver = new ResizeObserver(layout);
  patternObserver.observe(host);
}

function showLogin(notice = '') {
  closePalette();
  root.innerHTML = LOGIN_HTML;
  if (notice) {
    let noticeElement = root.querySelector('#login-error');
    if (!noticeElement) {
      const form = root.querySelector('form');
      if (form) {
        noticeElement = document.createElement('div');
        noticeElement.id = 'login-error';
        noticeElement.className = 'text-sm text-red-300';
        form.appendChild(noticeElement);
      }
    }
    if (noticeElement) noticeElement.textContent = notice;
  }
  startLogoPour();
  fillLoginPattern();
  const form = root.querySelector('form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = form.querySelector('input[name="email"]')?.value || '';
      const password = form.querySelector('input[name="password"]')?.value || '';
      const submit = form.querySelector('button[type="submit"]');
      const originalText = submit?.textContent;
      if (submit) { submit.disabled = true; submit.textContent = 'ПРОВЕРКА…'; }
      let message = root.querySelector('#login-error');
      if (!message) {
        message = document.createElement('div');
        message.id = 'login-error';
        message.className = 'text-sm text-red-300';
        form.appendChild(message);
      }
      message.textContent = '';
      signInWithEmailAndPassword(auth, email.trim(), password).catch(error => {
        const messages = {
          'auth/invalid-credential': 'Неверный email или пароль.',
          'auth/invalid-email': 'Проверь формат email.',
          'auth/user-disabled': 'Учётная запись отключена.',
          'auth/too-many-requests': 'Слишком много попыток. Попробуй позже.'
        };
        message.textContent = messages[error.code] || error.message || 'Не удалось войти через Firebase.';
      }).finally(() => {
        if (submit) { submit.disabled = false; submit.textContent = originalText || 'Продолжить'; }
      });
    });
  }
  const toggle = root.querySelector('button[aria-label*="ароль"], button[aria-label*="assword"], button[type="button"]');
  const pass = root.querySelector('input[type="password"]');
  if (toggle && pass) {
    const eye = toggle.querySelector('path');
    const eyeOpen =
      'M12 19c7.63 0 9.93-6.62 9.95-6.68.07-.21.07-.43 0-.63-.02-.07-2.32-6.68-9.95-6.68s-9.93 6.61-9.95 6.67c-.07.21-.07.43 0 .63.02.07 2.32 6.68 9.95 6.68Zm0-10c1.64 0 3 1.36 3 3s-1.36 3-3 3-3-1.36-3-3 1.36-3 3-3';
    const eyeOff =
      'M2.05 11.68c-.07.21-.07.43 0 .63.02.07 2.32 6.68 9.95 6.68.91 0 1.73-.1 2.49-.26L4.13 8.37c-1.49 1.65-2.06 3.28-2.08 3.31M21.95 12.32c.07-.21.07-.43 0-.63-.02-.07-2.32-6.68-9.95-6.68-1.84 0-3.36.39-4.61.97L2.71 1.29 1.3 2.7l4.32 4.32 3.69 3.69 3.98 3.98 3.33 3.33 4.68 4.68 1.41-1.41-4.32-4.32c2.61-1.95 3.55-4.61 3.56-4.65M12 9c1.64 0 3 1.36 3 3 0 .46-.11.89-.3 1.29l-3.98-3.98c.39-.19.83-.3 1.29-.3Z';
    toggle.addEventListener('click', () => {
      const show = pass.type === 'password';
      pass.type = show ? 'text' : 'password';
      toggle.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
      if (eye) eye.setAttribute('d', show ? eyeOff : eyeOpen);
    });
  }
}

async function boot() {
  const [icons, login] = await Promise.all([
    fetch('./icons.json').then((r) => {
      if (!r.ok) throw new Error('Не удалось загрузить icons.json: ' + r.status);
      return r.json();
    }),
    fetch('./login-live.html').then((r) => {
      if (!r.ok) throw new Error('Не удалось загрузить login-live.html: ' + r.status);
      return r.text();
    }),
  ]);
  ICONS = icons;
  LOGIN_HTML = login;
  wireShell();

  window.addEventListener('hashchange', () => {
    const r = (location.hash || '').replace(/^#/, '');
    if (document.getElementById('page') && ROUTES.has(r) && r !== currentRoute) navigate(r);
  });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (document.getElementById('palette')) closePalette();
      else if (document.getElementById('page')) openPalette();
    }
    if (e.key === 'Escape') closePalette();
  });

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.LUMIERA_USER = null;
      window.LUMIERA_CSRF = '';
      showLogin(loginNotice);
      loginNotice = '';
      return;
    }

    try {
      // Founder access is bound to the Firebase Authentication UID, never to an editable profile field.
      const isFounder = user.uid === 'fwSPX02fSNUlWk8jLdenR8cYJpk1';
      let profile = {};
      try {
        const profileSnapshot = await getDoc(doc(db, 'admins', user.uid));
        if (profileSnapshot.exists()) profile = profileSnapshot.data() || {};
      } catch (profileError) {
        if (!isFounder) throw profileError;
        console.warn('Founder profile document is optional; using the UID-bound founder role.', profileError);
      }

      const level = isFounder ? 9 : Number(profile.level);
      if (!isFounder && (profile.enabled !== true || !Number.isInteger(level) || level < 1 || level > 9)) {
        loginNotice = profile.enabled !== true
          ? 'Доступ отключён: в Firestore у admins/' + user.uid + ' должно быть enabled = true.'
          : 'Некорректный уровень доступа: в admins/' + user.uid + ' укажи level целым числом от 1 до 9.';
        await signOut(auth);
        return;
      }

      window.LUMIERA_CSRF = '';
      window.LUMIERA_USER = {
        uid: user.uid,
        username: String(isFounder ? (profile.name || 'Основатель Lumiera RP') : (profile.name || user.displayName || user.email || 'Администратор')),
        email: user.email || '',
        level
      };
      if (!location.hash) location.hash = '/dashboard';
      showApp();
    } catch (error) {
      root.textContent = 'Не удалось проверить доступ в Firebase: ' + error.message;
    }
  });
}

boot().catch((err) => {
  root.innerHTML = `<div style="padding:2rem;font-family:sans-serif;color:#fff">Replica failed to start: ${esc(
    String(err)
  )}</div>`;
});
