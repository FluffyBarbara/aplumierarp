'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 18) throw new Error('Требуется Node.js 18 или новее.');
  const serverRoot = path.resolve(process.argv[2] || 'E:\\Lumiera RP');
  const serverSource = path.join(serverRoot,'dotnet','resources','NeptuneEvo');
  const settingsDir = path.join(serverRoot,'settings');
  if (!fs.existsSync(serverSource)) throw new Error('Не найдена папка RedAge v3: '+serverSource);
  if (!fs.existsSync(settingsDir)) fs.mkdirSync(settingsDir,{recursive:true});

  const panelConfigPath = path.join(__dirname,'instance-config.json');
  const bridgeConfigPath = path.join(settingsDir,'adminWebApi.json');
  if (fs.existsSync(panelConfigPath) || fs.existsSync(bridgeConfigPath)) {
    throw new Error('Конфигурация уже существует и не будет перезаписана. Сначала сделай резервную копию.');
  }

  const rl = readline.createInterface({input:stdin,output:stdout});
  try {
    console.log('\nLUMIERA RP — ПЕРВИЧНАЯ НАСТРОЙКА LIVE ADMIN\n');
    const username = (await rl.question('Логин администратора панели (например admin@lumierarp.ru): ')).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username)) throw new Error('Укажи корректный email-логин.');
    const password = await rl.question('Пароль (не менее 14 символов): ');
    if (password.length < 14) throw new Error('Пароль должен содержать минимум 14 символов.');
    const levelRaw = (await rl.question('Уровень веб-доступа от 1 до 9 [9]: ')).trim();
    const level = levelRaw ? Number(levelRaw) : 9;
    if (!Number.isInteger(level) || level < 1 || level > 9) throw new Error('Уровень должен быть от 1 до 9.');

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password,salt,64).toString('hex');
    const token = crypto.randomBytes(48).toString('hex');
    const panelConfig = {
      bind:'127.0.0.1',port:8765,bridgeUrl:'http://127.0.0.1:8787',bridgeToken:token,
      sessionTtlHours:8,secureCookies:false,
      users:[{username,salt,passwordHash,level,enabled:true}]
    };
    const gameConfig = {Enabled:true,Prefix:'http://127.0.0.1:8787/',Token:token};
    fs.writeFileSync(panelConfigPath,JSON.stringify(panelConfig,null,2),{flag:'wx'});
    fs.writeFileSync(bridgeConfigPath,JSON.stringify(gameConfig,null,2),{flag:'wx'});

    console.log('\nКонфигурация создана.');
    console.log('Учётная запись: '+username+' (уровень '+level+')');
    console.log('Backend: '+panelConfigPath);
    console.log('Игровой сервер: '+bridgeConfigPath);
    console.log('\nСекреты не добавляются в Git. Не отправляй эти два файла в репозиторий или чат.');
    console.log('Далее запусти INSTALL_SERVER_BRIDGE.bat, пересобери NeptuneEvo и перезапусти сервер.');
  } finally { rl.close(); }
}

main().catch(error => { console.error('\nОШИБКА НАСТРОЙКИ: '+error.message); process.exitCode = 1; });
