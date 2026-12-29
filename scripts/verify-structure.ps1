$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path $PSScriptRoot -Parent

$requiredPaths = @(
    ".gitignore",
    "README.md",
    "manager-server\package.json",
    "manager-server\.env.example",
    "manager-server\ecosystem.config.cjs",
    "manager-server\README.md",
    "manager-server\src\app.js",
    "manager-server\src\config\env.js",
    "manager-server\src\config\logger.js",
    "manager-server\src\database\db.js",
    "manager-server\src\database\migrations.js",
    "manager-server\src\database\repositories.js",
    "manager-server\src\middleware\auth.middleware.js",
    "manager-server\src\middleware\error.middleware.js",
    "manager-server\src\middleware\rateLimit.middleware.js",
    "manager-server\src\middleware\rbac.middleware.js",
    "manager-server\src\services\auth.service.js",
    "manager-server\src\services\user.service.js",
    "manager-server\src\services\instance.service.js",
    "manager-server\src\services\resourceGuard.service.js",
    "manager-server\src\services\botAdapter.service.js",
    "manager-server\src\services\pm2Adapter.service.js",
    "manager-server\src\services\connection.service.js",
    "manager-server\src\services\eventBus.service.js",
    "manager-server\src\services\log.service.js",
    "manager-server\src\services\systemMetrics.service.js",
    "manager-server\src\controllers\auth.controller.js",
    "manager-server\src\controllers\user.controller.js",
    "manager-server\src\controllers\instance.controller.js",
    "manager-server\src\controllers\server.controller.js",
    "manager-server\src\controllers\bot.controller.js",
    "manager-server\src\controllers\deployment.controller.js",
    "manager-server\src\controllers\monitor.controller.js",
    "manager-server\src\controllers\connection.controller.js",
    "manager-server\src\controllers\settings.controller.js",
    "manager-server\src\routes\index.js",
    "manager-server\src\routes\auth.routes.js",
    "manager-server\src\routes\user.routes.js",
    "manager-server\src\routes\instance.routes.js",
    "manager-server\src\routes\server.routes.js",
    "manager-server\src\routes\bot.routes.js",
    "manager-server\src\routes\deployment.routes.js",
    "manager-server\src\routes\monitor.routes.js",
    "manager-server\src\routes\connection.routes.js",
    "manager-server\src\routes\settings.routes.js",
    "manager-server\src\utils\asyncHandler.js",
    "manager-server\src\utils\httpError.js",
    "manager-server\src\utils\redact.js",
    "manager-server\src\utils\ringBuffer.js",
    "manager-server\src\utils\sessionGuard.js",
    "manager-server\src\utils\validators.js",
    "manager-server\tests\app.test.js",
    "manager-server\tests\multi-user.test.js",
    "manager-server\tests\safety.test.js",
    "docs\architecture.md",
    "docs\installation.md",
    "docs\api-reference.md",
    "docs\security.md",
    "docs\deployment.md",
    "docs\donix-multi-instance.md",
    "scripts\termux-install.sh",
    "scripts\termux-start.sh",
    "scripts\termux-stop.sh",
    "scripts\termux-health.sh",
    "scripts\backup-manager.sh",
    "scripts\backup-project.ps1"
)

$missing = @()
foreach ($rel in $requiredPaths) {
    $full = Join-Path $ProjectRoot $rel
    if (-not (Test-Path $full)) {
        $missing += $rel
    }
}

if ($missing.Count -gt 0) {
    Write-Error ("Missing expected files:`n" + ($missing -join "`n"))
    exit 1
}

Write-Host "Phase 2 structure verification PASSED ($($requiredPaths.Count) required files present; protected bot directory not inspected)."
