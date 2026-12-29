param(
    [string]$Destination = (Join-Path (Split-Path $PSScriptRoot -Parent) ("backups\snapshot-" + (Get-Date -Format "yyyyMMdd-HHmmss"))),
    [switch]$IncludeBotCode
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path $PSScriptRoot -Parent

New-Item -ItemType Directory -Path $Destination -Force | Out-Null

$folders = @("manager-server", "docs", "scripts", ".idea")
foreach ($folder in $folders) {
    $src = Join-Path $ProjectRoot $folder
    if (Test-Path $src) {
        $dst = Join-Path $Destination $folder
        robocopy $src $dst /E /XD node_modules data caches /XF *.log .env | Out-Null
    }
}

foreach ($file in @(".gitignore", "README.md")) {
    $src = Join-Path $ProjectRoot $file
    if (Test-Path $src) {
        Copy-Item $src (Join-Path $Destination $file) -Force
    }
}

if ($IncludeBotCode) {
    $botSrc = Join-Path $ProjectRoot "temp\DonixBot-MD-deploy"
    if (Test-Path $botSrc) {
        $botDst = Join-Path $Destination "temp\DonixBot-MD-deploy"
        # Explicitly exclude node_modules, session, pairing_sessions, and baileys_store.json
        robocopy $botSrc $botDst /E /XD node_modules session pairing_sessions .git tmp temp /XF baileys_store.json .env | Out-Null
    }
}

Write-Host "Backup complete (secrets, node_modules, and WhatsApp session files excluded): $Destination"
