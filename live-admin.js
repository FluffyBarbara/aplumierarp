const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ACTIONS = [
  {id:'kick',label:'Кик',level:2,reason:true},
  {id:'mute',label:'Мут',level:2,reason:true},
  {id:'warn',label:'Варн',level:3,reason:true},
  {id:'ban',label:'Бан',level:4,reason:true},
  {id:'givemoney',label:'Выдать деньги',level:8},
  {id:'setadminrank',label:'Изменить ранг',level:7}
];
let players=[];
let selectedSid=null;
let timer=null;

async function api(url,options={}) {
  const headers={...(options.headers||{})};
  if(options.body)headers['Content-Type']='application/json';
  if(options.mutate)headers['X-CSRF-Token']=window.LUMIERA_CSRF||'';
  const response=await fetch(url,{credentials:'same-origin',...options,headers});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.ok===false)throw new Error(data.error||data.message||('HTTP '+response.status));
  return data;
}
function status(text,error) {
  const el=document.getElementById('live-status');
  if(el){el.textContent=text;el.className=error?'text-xs font-semibold text-red-300':'text-xs font-semibold text-emerald-300';}
}
function showMessage(text,error) {
  const el=document.getElementById('live-message');
  if(!el)return;
  el.hidden=false;
  el.textContent=text;
  el.className='rounded-md border p-3 text-sm '+(error?'border-red-400/40 text-red-200':'border-emerald-400/40 text-emerald-200');
}
function drawPlayers() {
  const list=document.getElementById('live-player-list');
  const q=(document.getElementById('live-search')?.value||'').trim().toLowerCase();
  if(!list)return;
  const shown=players.filter(p=>!q||[p.name,p.sid,p.uuid].join(' ').toLowerCase().includes(q));
  const count=document.getElementById('live-count');
  if(count)count.textContent=shown.length+' / '+players.length+' игроков';
  if(!shown.length){list.textContent='Игроки не найдены или сервер пуст.';return;}
  list.innerHTML=shown.map(p=>'<button type="button" data-sid="'+Number(p.sid)+'" class="flex w-full items-center gap-3 rounded-md border px-3 py-2.5 text-left '+(Number(p.sid)===Number(selectedSid)?'border-accent/50 bg-accent/10':'border-transparent hover:bg-white/5')+'"><span class="flex size-9 items-center justify-center rounded-md bg-accent/15 font-bold text-accent">'+esc(String(p.name||'?').slice(0,1).toUpperCase())+'</span><span class="min-w-0 flex-1"><b class="block truncate text-sm text-white">'+esc(p.name)+'</b><small class="text-xs text-text-muted">SID '+Number(p.sid)+' · UUID '+Number(p.uuid)+' · ADM '+Number(p.adminLevel)+'</small></span><span class="text-xs text-text-secondary">'+Number(p.money).toLocaleString('ru-RU')+' $</span></button>').join('');
  list.querySelectorAll('[data-sid]').forEach(button=>button.addEventListener('click',()=>selectPlayer(Number(button.dataset.sid))));
}
function selectPlayer(sid) {
  selectedSid=sid;
  const p=players.find(x=>Number(x.sid)===sid);
  if(!p)return;
  const el=document.getElementById('live-selected');
  if(el)el.innerHTML='<b class="text-white">'+esc(p.name)+'</b><div class="mt-1 text-xs text-text-muted">SID '+Number(p.sid)+' · UUID '+Number(p.uuid)+' · ADM '+Number(p.adminLevel)+'</div>';
  const submit=document.getElementById('live-submit');
  if(submit)submit.disabled=false;
  drawPlayers();
}
async function refreshPlayers() {
  const online=document.getElementById('live-online');
  if(!online)return;
  try {
    await api('/api/health');
    const data=await api('/api/game/players');
    players=Array.isArray(data.players)?data.players:[];
    online.textContent=String(data.online??players.length);
    status('Игровой сервер онлайн',false);
    drawPlayers();
    if(selectedSid!==null&&!players.some(p=>Number(p.sid)===Number(selectedSid))){
      selectedSid=null;
      const selected=document.getElementById('live-selected');
      if(selected)selected.textContent='Игрок вышел с сервера.';
      const submit=document.getElementById('live-submit');
      if(submit)submit.disabled=true;
    }
  } catch(e) {
    players=[];selectedSid=null;online.textContent='—';
    status('Нет связи: '+e.message,true);
    drawPlayers();
    const submit=document.getElementById('live-submit');
    if(submit)submit.disabled=true;
  }
}
function updateFields() {
  const type=document.getElementById('live-type')?.value;
  document.getElementById('live-duration-wrap').hidden=!['mute','ban'].includes(type);
  document.getElementById('live-amount-wrap').hidden=type!=='givemoney';
  document.getElementById('live-rank-wrap').hidden=type!=='setadminrank';
  document.getElementById('live-duration-label').textContent=type==='ban'?'Срок блокировки (дни)':'Срок мута (минуты)';
}
async function submitAction(event) {
  event.preventDefault();
  const player=players.find(p=>Number(p.sid)===Number(selectedSid));
  if(!player)return showMessage('Сначала выбери онлайн-игрока.',true);
  const type=document.getElementById('live-type').value;
  const payload={
    type:type,sid:Number(player.sid),
    reason:document.getElementById('live-reason').value.trim(),
    duration:Number(document.getElementById('live-duration').value||0),
    amount:Number(document.getElementById('live-amount').value||0),
    rank:Number(document.getElementById('live-rank').value||0)
  };
  if(['kick','ban','mute','warn'].includes(type)&&!payload.reason)return showMessage('Укажи причину наказания.',true);
  const label=(ACTIONS.find(a=>a.id===type)||{}).label||type;
  if(!confirm('Подтвердить действие «'+label+'» для '+player.name+' (SID '+player.sid+')?'))return;
  const button=document.getElementById('live-submit');
  button.disabled=true;button.textContent='ВЫПОЛНЯЕМ…';
  try {
    const result=await api('/api/game/actions',{method:'POST',body:JSON.stringify(payload),mutate:true});
    showMessage(result.message||'Действие выполнено.',false);
    document.getElementById('live-reason').value='';
    await refreshPlayers();
  } catch(e) {showMessage(e.message,true);}
  finally {button.textContent='Выполнить действие';button.disabled=selectedSid===null;}
}
async function loadAudit() {
  const box=document.getElementById('live-audit');
  try {
    const data=await api('/api/audit');
    const rows=data.records||[];
    box.hidden=false;
    if(!rows.length){box.textContent='Записей пока нет.';return;}
    box.innerHTML='<div class="overflow-x-auto"><table class="w-full text-left text-xs"><thead><tr class="border-b border-border text-text-muted"><th class="p-2">Время</th><th class="p-2">Сотрудник</th><th class="p-2">Действие</th><th class="p-2">SID</th><th class="p-2">Результат</th></tr></thead><tbody>'+rows.map(r=>'<tr class="border-b border-border/60 text-text-secondary"><td class="whitespace-nowrap p-2">'+esc(r.at)+'</td><td class="p-2">'+esc(r.actor)+'</td><td class="p-2">'+esc(r.action||r.event)+'</td><td class="p-2">'+esc(r.targetSid??'')+'</td><td class="p-2">'+esc(r.result||r.error||'')+'</td></tr>').join('')+'</tbody></table></div>';
  } catch(e){box.hidden=false;box.textContent=e.message;}
}
export function renderLiveAdmin() {
  const level=Number(window.LUMIERA_USER?.level||0);
  const allowed=ACTIONS.filter(a=>level>=a.level);
  return '<div class="flex min-h-0 flex-1 flex-col gap-3">'+
    '<div class="flex flex-wrap items-start justify-between gap-3"><div><h1 class="text-xl font-bold text-white">LIVE ADMIN</h1><p class="mt-1 text-sm text-text-muted">Онлайн-игроки и действия через RedAge v3</p></div><div class="text-right"><div id="live-status" class="text-xs text-amber-300">Проверка соединения…</div><div class="mt-1 text-xs text-text-muted">Онлайн: <b id="live-online" class="text-white">—</b></div></div></div>'+
    '<div class="grid min-h-0 flex-1 gap-3 xl:grid-cols-2">'+
      '<section class="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background-secondary"><div class="border-b border-border p-3"><input id="live-search" type="search" placeholder="Поиск по нику, SID или UUID…" class="h-9 w-full rounded-md border border-border bg-background px-3 text-sm text-white"><div id="live-count" class="mt-2 text-xs text-text-muted">Загрузка…</div></div><div id="live-player-list" class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">Подключаемся…</div></section>'+
      '<section class="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-background-secondary p-4"><div><div class="text-xs font-bold uppercase text-text-muted">Выбранный игрок</div><div id="live-selected" class="mt-2 rounded-md border border-border bg-background p-3 text-sm text-text-muted">Выбери игрока слева.</div></div>'+
      '<form id="live-form" class="flex flex-col gap-3"><div><label for="live-type" class="mb-1 block text-xs text-text-muted">Действие</label><select id="live-type" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white">'+allowed.map(a=>'<option value="'+a.id+'">'+a.label+'</option>').join('')+'</select></div>'+
      '<div id="live-duration-wrap"><label id="live-duration-label" for="live-duration" class="mb-1 block text-xs text-text-muted">Срок мута (минуты)</label><input id="live-duration" type="number" min="1" max="10080" value="30" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>'+
      '<div id="live-amount-wrap" hidden><label for="live-amount" class="mb-1 block text-xs text-text-muted">Сумма</label><input id="live-amount" type="number" min="-1000000" max="1000000" value="1000" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>'+
      '<div id="live-rank-wrap" hidden><label for="live-rank" class="mb-1 block text-xs text-text-muted">Новый ранг (0–8)</label><input id="live-rank" type="number" min="1" max="8" value="1" class="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-white"></div>'+
      '<div><label for="live-reason" class="mb-1 block text-xs text-text-muted">Причина / комментарий</label><textarea id="live-reason" maxlength="160" rows="3" placeholder="Причина наказания" class="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-white"></textarea></div>'+
      '<button id="live-submit" type="submit" disabled class="h-10 rounded-md bg-accent px-4 text-sm font-bold text-white disabled:opacity-40">Выполнить действие</button><div id="live-message" hidden role="status" aria-live="polite"></div></form>'+
      '<p class="rounded-md border border-border bg-background p-3 text-xs leading-5 text-text-muted">Список показывает только игроков онлайн. Офлайн-наказания и исторические таблицы требуют отдельного подключения к БД.</p></section></div>'+
    '<section class="rounded-lg border border-border bg-background-secondary p-3"><div class="flex items-center justify-between gap-3"><div><b class="text-sm text-white">Журнал административных действий</b><p class="mt-1 text-xs text-text-muted">Доступен только уровню 9.</p></div><button id="live-audit-button" type="button" '+(level<9?'disabled':'')+' class="h-8 rounded-md border border-border bg-background px-3 text-xs text-white disabled:opacity-40">Открыть журнал</button></div><div id="live-audit" hidden class="mt-3"></div></section></div>';
}
export function wireLiveAdmin() {
  if(timer)clearInterval(timer);
  document.getElementById('live-search')?.addEventListener('input',drawPlayers);
  document.getElementById('live-type')?.addEventListener('change',updateFields);
  document.getElementById('live-form')?.addEventListener('submit',submitAction);
  document.getElementById('live-audit-button')?.addEventListener('click',loadAudit);
  updateFields();
  refreshPlayers();
  timer=setInterval(()=>{if(!document.getElementById('live-player-list')){clearInterval(timer);timer=null;}else refreshPlayers();},10000);
}
