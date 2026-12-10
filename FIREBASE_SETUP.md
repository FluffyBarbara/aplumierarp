# Подключение панели Lumiera RP к Firebase

## 1. Веб-приложение

Панель размещается на GitHub Pages и обращается к Firebase напрямую по HTTPS. Локальный Node.js backend и локальные HTTP-порты для веб-панели не нужны.

Файл firebase.js уже содержит публичный Firebase Web config проекта aplumeriapanel. Значения Web API config не являются серверным паролем. Защита обеспечивается Firebase Authentication и Firestore Security Rules.

В Firebase Authentication включи способ входа Email/Password и создай учётные записи сотрудников.

## 2. Firestore Security Rules

Открой Firestore Database → Rules и вставь содержимое файла firestore.rules.

Правила запрещают браузеру менять админские уровни, список игроков, статусы сервера и журнал аудита. Сотрудник может создавать только разрешённые ему команды. Проверка уровня выполняется по документу admins/{uid}.

## 3. Добавление основателя/администратора в Firestore

После создания пользователя в Authentication скопируй его UID.

В Firestore создай коллекцию admins, а внутри документ с ID, равным UID пользователя. Пример полей:

{
  "enabled": true,
  "level": 9,
  "name": "Имя_Фамилия"
}

Уровни доступа: 1–9. Этот документ создаётся вручную в Firebase Console; клиентская панель не может выдать себе права.

## 4. Сервисный аккаунт игрового сервера

Это отдельный ключ для C# игрового сервера. Он не должен попадать в GitHub или браузер.

1. В Google Cloud Console выбери проект aplumeriapanel.
2. В IAM & Admin → Service Accounts создай сервисный аккаунт для игрового сервера.
3. Выдай ему роль Cloud Datastore User.
4. Создай JSON key и скачай файл.
5. Сохрани его локально; установщик INSTALL_FIREBASE_BRIDGE.bat скопирует его в settings/firebase-service-account.json в корне игрового сервера.

Не загружай этот JSON в GitHub. Файл добавлен в исключения Git.

## 5. Игровой модуль NeptuneEvo

Останови ragemp-server.exe, затем запусти INSTALL_FIREBASE_BRIDGE.bat из репозитория и укажи корень сервера, например E:\Lumiera RP.

Установщик копирует FirebaseAdminBridge.cs в dotnet/resources/NeptuneEvo/Core, добавляет NuGet-пакет Google.Cloud.Firestore и собирает Debug DLL.

После запуска игрового сервера C# модуль:
- публикует статус сервера и онлайн-игроков в Firestore;
- забирает документы со статусом pending из adminCommands;
- повторно проверяет действующий уровень сотрудника по admins/{uid};
- исполняет действие на игровом потоке;
- записывает результат команды и событие в adminAudit.

Модуль сам устанавливает исходящее HTTPS-соединение с Google Cloud. Он не открывает HTTP listener и не требует публичного IP или проброса портов.

## 6. Проверка

1. Открой GitHub Pages: https://fluffybarbara.github.io/aplumierarp/.
2. Войди учётной записью из Firebase Authentication.
3. Проверь, что у пользователя есть включённый документ admins/{uid}.
4. Запусти RAGE:MP.
5. В LIVE ADMIN должен появиться статус подключения к Firebase и список игроков.
6. Проверь административное действие на тестовом игроке.

Если сервер не появляется в панели, сначала проверь файл service account, роль Cloud Datastore User, Firestore Rules и журнал RAGE:MP.
