'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'instance-config.json');
const AUDIT_PATH = path.join(__dirname, 'data', 'audit.jsonl');

if (!fs.existsSync(CONFIG_PATH)) {
  console.error('[Lumiera RP] Не найдена backend/instance-config.json. Запусти SETUP_LUMIERA_ADMIN.bat.');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
if (!Array.isArray(config.users) || config.users.length === 0 || !config.bridgeToken) {
  console.error('[Lumiera RP] Конфигурация неполная. Повтори настройку.');
  process.exit(1);
}

const sessions = new Map();
const loginAttempts = new Map();
const sessionTtlMs = Math.max(1, Number(config.sessionTtlHours || 8)) * 60 * 60 * 1000;
const ACTION_LEVELS = Object.freeze({ kick: 2, mute: 2, warn: 3, ban: 4, givemoney: 8, setadminrank: 7 });
const MIME = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp',
  '.json':'application/json; charset=utf-8','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff'
};
fs.mkdirSync(path.dirname(AUDIT_PATH), { recursive: true });

function sendJson(res, status, value, headers) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, Object.assign({
    'Content-Type':'application/json; charset=utf-8',
    'Content-Length':body.length,
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'same-origin'
  }, headers || {}));
  res.end(body);
}
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const index = part.indexOf('=');
    if (index >= 0) out[part.slice(0,index).trim()] = part.slice(index+1).trim();
  });
  return out;
}
function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a,b);
}
function getSession(req) {
  const id = parseCookies(req.headers.cookie).lumiera_session;
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) { sessions.delete(id); return null; }
  session.expiresAt = Date.now() + sessionTtlMs;
  return session;
}
function requireSession(req, res, minLevel, checkCsrf) {
  const session = getSession(req);
  if (!session) {
    sendJson(res,401,{ok:false,error:'Сессия завершена. Войди в панель заново.'});
    return null;
  }
  if (session.user.level < (minLevel || 1)) {
    sendJson(res,403,{ok:false,error:'Недостаточно прав для этого действия.'});
    return null;
  }
  if (checkCsrf && !safeEqual(req.headers['x-csrf-token'],session.csrf)) {
    sendJson(res,403,{ok:false,error:'CSRF-проверка не пройдена. Обнови страницу.'});
    return null;
  }
  return session;
}
function readJson(req, limit) {
  return new Promise((resolve,reject) => {
    let size = 0;
    const chunks = [];
    req.on('data',chunk => {
      size += chunk.length;
      if (size > (limit || 32768)) {
        reject(Object.assign(new Error('Слишком большой запрос.'),{statusCode:413}));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end',() => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (_) { reject(Object.assign(new Error('Некорректный JSON.'),{statusCode:400})); }
    });
    req.on('error',reject);
  });
}
function audit(entry) {
  fs.appendFile(AUDIT_PATH,JSON.stringify(Object.assign({at:new Date().toISOString()},entry))+'\n',error => {
    if (error) console.error('[Lumiera RP] Ошибка записи аудита: '+error.message);
  });
}
function canAttemptLogin(ip) {
  const now = Date.now();
  let state = loginAttempts.get(ip);
  if (!state || state.resetAt <= now) state = {count:0,resetAt:now+15*60*1000};
  if (state.count >= 10) { loginAttempts.set(ip,state); return false; }
  state.count += 1;
  loginAttempts.set(ip,state);
  return true;
}
function verifyPassword(password,user) {
  if (!user || !user.salt || !user.passwordHash) return false;
  const actual = crypto.scryptSync(String(password),user.salt,64);
  const expected = Buffer.from(user.passwordHash,'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual,expected);
}
async function bridgeRequest(route,options) {
  const base = String(config.bridgeUrl || 'http://127.0.0.1:8787').replace(/\/$/,'');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),6000);
  try {
    const opts = options || {};
    const response = await fetch(base+route,{
      method:opts.method || 'GET',
      headers:Object.assign({'X-Lumiera-Bridge-Token':config.bridgeToken},opts.body ? {'Content-Type':'application/json'} : {}),
      body:opts.body ? JSON.stringify(opts.body) : undefined,
      signal:controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw Object.assign(new Error(data.message || ('Game bridge HTTP '+response.status)), { statusCode: response.status });
    return data;
  } catch (error) {
    if (!error.statusCode) error.statusCode = error.name === 'AbortError' ? 504 : 503;
    throw error;
  } finally { clearTimeout(timeout); }
}
function normaliseReason(value) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,160);
}

async function handleApi(req,res,url) {
  if (req.method === 'GET' && url.pathname === '/api/auth/session') {
    const session = getSession(req);
    return sendJson(res,200,session
      ? {ok:true,authenticated:true,csrf:session.csrf,user:{username:session.user.username,level:session.user.level}}
      : {ok:true,authenticated:false});
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!canAttemptLogin(ip)) return sendJson(res,429,{ok:false,error:'Слишком много попыток. Попробуй позже.'});
    try {
      const body = await readJson(req,8192);
      const username = String(body.username || '').trim().toLowerCase();
      const user = config.users.find(item => item.enabled !== false && String(item.username || '').trim().toLowerCase() === username);
      if (!user || !verifyPassword(body.password || '',user)) {
        audit({event:'login_failed',username:username.slice(0,80),ip});
        return sendJson(res,401,{ok:false,error:'Неверный логин или пароль.'});
      }
      const sessionId = crypto.randomBytes(32).toString('hex');
      const csrf = crypto.randomBytes(24).toString('hex');
      sessions.set(sessionId,{user:{username:user.username,level:Number(user.level)},csrf,expiresAt:Date.now()+sessionTtlMs});
      loginAttempts.delete(ip);
      audit({event:'login',actor:user.username,level:user.level,ip});
      const secure = config.secureCookies ? '; Secure' : '';
      const cookie = 'lumiera_session='+sessionId+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+Math.floor(sessionTtlMs/1000)+secure;
      return sendJson(res,200,{ok:true,csrf,user:{username:user.username,level:Number(user.level)}},{'Set-Cookie':cookie});
    } catch (error) {
      return sendJson(res,error.statusCode || 400,{ok:false,error:error.message});
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
    const session = requireSession(req,res,1,true);
    if (!session) return;
    sessions.delete(parseCookies(req.headers.cookie).lumiera_session);
    audit({event:'logout',actor:session.user.username});
    return sendJson(res,200,{ok:true},{'Set-Cookie':'lumiera_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
  }

  if (req.method === 'GET' && url.pathname === '/api/health') {
    try {
      const bridge = await bridgeRequest('/health');
      return sendJson(res,200,{ok:true,backend:'online',bridge:'online',server:bridge.data || null});
    } catch (error) {
      return sendJson(res,503,{ok:false,backend:'online',bridge:'offline',error:error.message});
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/game/players') {
    const session = requireSession(req,res,1,false);
    if (!session) return;
    try {
      const result = await bridgeRequest('/players');
      const query = String(url.searchParams.get('q') || '').toLowerCase().trim();
      const players = (result.data && result.data.players || []).filter(player =>
        !query || (String(player.name)+' '+player.sid+' '+player.uuid).toLowerCase().includes(query)
      );
      return sendJson(res,200,{ok:true,online:players.length,players});
    } catch (error) {
      return sendJson(res,503,{ok:false,error:'Игровой сервер недоступен: '+error.message});
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/game/actions') {
    const session = requireSession(req,res,1,true);
    if (!session) return;
    try {
      const body = await readJson(req);
      const type = String(body.type || '').toLowerCase();
      const requiredLevel = ACTION_LEVELS[type];
      if (!requiredLevel) return sendJson(res,400,{ok:false,error:'Неизвестное действие.'});
      if (session.user.level < requiredLevel) return sendJson(res,403,{ok:false,error:'Недостаточно прав для этого действия.'});
      const sid = Number(body.sid);
      if (!Number.isInteger(sid) || sid < 0) return sendJson(res,400,{ok:false,error:'Некорректный SID игрока.'});

      const action = {
        type:type,sid:sid,reason:normaliseReason(body.reason),
        duration:Math.trunc(Number(body.duration || 0)),
        amount:Math.trunc(Number(body.amount || 0)),
        rank:Math.trunc(Number(body.rank || 0)),
        actorName:session.user.username,actorLevel:session.user.level
      };
      if (['kick','ban','mute','warn'].includes(type) && !action.reason) return sendJson(res,400,{ok:false,error:'Укажи причину наказания.'});
      if (type === 'ban' && (action.duration < 1 || action.duration > 3650)) return sendJson(res,400,{ok:false,error:'Срок бана должен быть от 1 до 3650 дней.'});
      if (type === 'mute' && (action.duration < 5 || action.duration > 10080)) return sendJson(res,400,{ok:false,error:'Срок мута должен быть от 5 до 10080 минут.'});
      if (type === 'givemoney' && (!action.amount || Math.abs(action.amount) > 1000000)) return sendJson(res,400,{ok:false,error:'Сумма должна быть от -1 000 000 до 1 000 000 и не равна нулю.'});
      if (type === 'setadminrank' && (action.rank < 1 || action.rank > 8 || action.rank >= session.user.level)) return sendJson(res,400,{ok:false,error:'Новый ранг должен быть от 1 до 8 и ниже твоего уровня.'});

      const result = await bridgeRequest('/action',{method:'POST',body:action});
      audit({event:'admin_action',actor:session.user.username,actorLevel:session.user.level,action:type,targetSid:sid,reason:action.reason,duration:action.duration,amount:action.amount,rank:action.rank,result:result.message});
      return sendJson(res,200,{ok:true,message:result.message || 'Действие выполнено.'});
    } catch (error) {
      audit({event:'admin_action_failed',actor:session.user.username,error:String(error.message).slice(0,200)});
      return sendJson(res,error.statusCode || 400,{ok:false,error:error.message});
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/audit') {
    const session = requireSession(req,res,9,false);
    if (!session) return;
    try {
      const lines = fs.existsSync(AUDIT_PATH) ? fs.readFileSync(AUDIT_PATH,'utf8').trim().split(/\r?\n/).filter(Boolean).slice(-200) : [];
      const records = lines.map(line => { try { return JSON.parse(line); } catch (_) { return null; } }).filter(Boolean).reverse();
      return sendJson(res,200,{ok:true,records});
    } catch (_) {
      return sendJson(res,500,{ok:false,error:'Не удалось прочитать журнал.'});
    }
  }

  return sendJson(res,404,{ok:false,error:'API route not found.'});
}

function serveStatic(req,res,url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res,405,{ok:false,error:'Method not allowed'});
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch (_) { return sendJson(res,400,{ok:false,error:'Bad path'}); }
  if (pathname === '/') pathname = '/index.html';
  const target = path.resolve(ROOT,'.'+pathname);
  const relative = path.relative(ROOT,target).replace(/\\/g,'/');
  if (!target.startsWith(ROOT+path.sep) || relative.startsWith('backend/') || relative.startsWith('server-addon/') ||
      relative.startsWith('.git/') || relative === '.gitignore' || relative.endsWith('.jsonl') ||
      relative.includes('instance-config.json')) {
    return sendJson(res,404,{ok:false,error:'Not found'});
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return sendJson(res,404,{ok:false,error:'Not found'});
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200,{
    'Content-Type':MIME[ext] || 'application/octet-stream',
    'Cache-Control':['.html','.js'].includes(ext) ? 'no-store' : 'public, max-age=300',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'self' data: blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(target).pipe(res);
}

const host = config.bind || '127.0.0.1';
const port = Number(config.port || 8765);
if (!['127.0.0.1','::1','localhost'].includes(host)) throw new Error('Backend может слушать только loopback.');
const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://127.0.0.1:'+port);
    if (url.pathname.startsWith('/api/')) return await handleApi(req,res,url);
    return serveStatic(req,res,url);
  } catch (error) {
    console.error('[Lumiera RP] request error:',error.message);
    if (!res.headersSent) sendJson(res,500,{ok:false,error:'Внутренняя ошибка сервера.'});
    else res.destroy();
  }
});
server.listen(port,host,() => {
  console.log('');
  console.log('[LUMIERA RP] Административная панель: http://'+host+':'+port+'/');
  console.log('[LUMIERA RP] Игровой мост: '+(config.bridgeUrl || 'http://127.0.0.1:8787'));
  console.log('[LUMIERA RP] Сервер слушает только localhost.');
  console.log('');
});
server.on('error',error => { console.error('[Lumiera RP] server error:',error.message); process.exitCode = 1; });
process.on('SIGINT',() => { sessions.clear(); server.close(() => process.exit(0)); });
