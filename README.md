# Lumiera RP — Admin Panel

Веб-панель Lumiera RP размещается на **GitHub Pages**. Firebase Authentication отвечает за вход сотрудников, Cloud Firestore — за данные панели и очередь административных команд. Панель не требует локального Node.js backend, локальных IP-адресов или открытых HTTP-портов.

## GitHub Pages

Адрес панели: https://fluffybarbara.github.io/aplumierarp/

Ветка main предназначена для публикации. Все клиентские ресурсы загружаются относительными путями, чтобы приложение работало в подкаталоге GitHub Pages.

## Firebase

Firebase Web config находится в firebase.js и относится к проекту aplumeriapanel.

- Firebase Authentication: Email/Password.
- Cloud Firestore: учётные записи сотрудников, статусы сервера, онлайн-игроки, очередь команд и аудит.
- Firestore Security Rules: файл firestore.rules.
- Полная инструкция: FIREBASE_SETUP.md.

Для каждого сотрудника в Firestore должна существовать запись admins/{uid} с полями enabled: true, level: 1..9 и name. UID берётся из Firebase Authentication. Клиент не может менять эту коллекцию.

## Подключение NeptuneEvo

Игровой C# модуль находится в server-addon/FirebaseAdminBridge.cs.

Запусти INSTALL_FIREBASE_BRIDGE.bat, укажи корень игрового сервера и путь к JSON-ключу сервисного аккаунта. Ключ копируется локально в settings/firebase-service-account.json и не должен коммититься. Сервисному аккаунту нужна роль Cloud Datastore User в проекте aplumeriapanel.

C# модуль сам обращается к Firestore по исходящему HTTPS, публикует онлайн-игроков, забирает очередь adminCommands, повторно проверяет уровень сотрудника и записывает результат в adminAudit. Локального HTTP bridge или открытого игрового порта нет.

## Важно

- Никогда не загружай JSON service-account key в GitHub.
- Не выдавай всем пользователям права администратора через открытые Firestore Rules.
- Тестируй наказания и выдачу денег сначала на тестовом сервере.
- Старые файлы в backend/ и прежние BAT-скрипты относятся к локальной Node.js версии и для GitHub Pages + Firebase не используются.
