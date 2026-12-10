$ErrorActionPreference = 'Stop'
$PanelRoot = $PSScriptRoot
$ServerRoot = Read-Host 'Путь к корню сервера [E:\Lumiera RP]'
if ([string]::IsNullOrWhiteSpace($ServerRoot)) { $ServerRoot = 'E:\Lumiera RP' }

$Resource = Join-Path $ServerRoot 'dotnet\resources\NeptuneEvo'
$Source = Join-Path $PanelRoot 'server-addon\FirebaseAdminBridge.cs'
$TargetDir = Join-Path $Resource 'Core'
$Target = Join-Path $TargetDir 'FirebaseAdminBridge.cs'
$Settings = Join-Path $ServerRoot 'settings'
$Key = Join-Path $Settings 'firebase-service-account.json'
$ProjectId = 'aplumeriapanel'

if (!(Test-Path -LiteralPath $Source)) { throw "Не найден исходник: $Source" }
$Csproj = Join-Path $Resource 'NeptuneEvo.csproj'
if (!(Test-Path -LiteralPath $Csproj)) { throw "Не найден проект: $Csproj" }

$Server = Get-Process -Name 'ragemp-server' -ErrorAction SilentlyContinue
if ($Server) { throw 'Останови ragemp-server.exe перед сборкой, затем повтори установку.' }

New-Item -ItemType Directory -Force -Path $Settings, $TargetDir | Out-Null

if (!(Test-Path -LiteralPath $Key)) {
    Write-Host ''
    Write-Host 'Нужен JSON-ключ сервисного аккаунта Google Cloud.' -ForegroundColor Yellow
    Write-Host 'Он должен относиться к проекту aplumeriapanel и иметь роль Cloud Datastore User.'
    $KeySource = Read-Host 'Полный путь к скачанному service-account.json'
    if (!(Test-Path -LiteralPath $KeySource)) { throw 'JSON-ключ не найден.' }
    $KeySource = (Resolve-Path -LiteralPath $KeySource).Path
    Copy-Item -LiteralPath $KeySource -Destination $Key -Force
}

$keyJson = Get-Content -LiteralPath $Key -Raw | ConvertFrom-Json
if ($keyJson.project_id -ne $ProjectId) {
    throw "Ключ относится к проекту '$($keyJson.project_id)', а нужен '$ProjectId'."
}

$LegacyBridge = Join-Path $TargetDir 'WebAdminBridge.cs'
if (Test-Path -LiteralPath $LegacyBridge) {
    $backup = "$LegacyBridge.legacy-disabled"
    Move-Item -LiteralPath $LegacyBridge -Destination $backup -Force
    Write-Host 'Старый локальный HTTP bridge отключён.' -ForegroundColor Yellow
}

if (Test-Path -LiteralPath $Target) {
    Copy-Item -LiteralPath $Target -Destination "$Target.backup" -Force
}
Copy-Item -LiteralPath $Source -Destination $Target -Force
Write-Host "Скопирован: $Target" -ForegroundColor Green

[xml]$xml = Get-Content -LiteralPath $Csproj -Raw
$package = $xml.SelectSingleNode("//PackageReference[@Include='Google.Cloud.Firestore']")
if ($null -eq $package) {
    $group = $xml.SelectSingleNode("//ItemGroup[PackageReference]")
    if ($null -eq $group) { throw 'В NeptuneEvo.csproj не найден ItemGroup с пакетами.' }
    $node = $xml.CreateElement('PackageReference')
    $node.SetAttribute('Include', 'Google.Cloud.Firestore')
    $node.SetAttribute('Version', '3.10.0')
    [void]$group.AppendChild($node)
    $xml.Save($Csproj)
    Write-Host 'Добавлен Google.Cloud.Firestore 3.10.0.' -ForegroundColor Green
} else {
    Write-Host 'Google.Cloud.Firestore уже подключён.' -ForegroundColor Green
}

Write-Host ''
Write-Host 'Собираю NeptuneEvo (Debug)...' -ForegroundColor Cyan
dotnet build $Csproj --configuration Debug --verbosity minimal
if ($LASTEXITCODE -ne 0) {
    throw 'Сборка завершилась с ошибкой. Пришли полный текст ошибки.'
}

Write-Host ''
Write-Host 'ГОТОВО: Firebase bridge собран.' -ForegroundColor Green
Write-Host "Service account хранится локально: $Key"
Write-Host 'Не загружай этот JSON в GitHub.'
