# Deploys TST Kentucky to Fly.io.
#
# One Docker build (see ../Dockerfile) compiles the frontend and copies its
# static output into the backend's public/ folder, then runs a single
# Fastify server that serves both the API and the UI — so this one command
# deploys frontend and backend together. There is no separate frontend
# deploy step.
#
# Checks required secrets are set before deploying (the app refuses to even
# boot without SESSION_SECRET, and every admin action 401s without
# ADMIN_STUB_KEY — better to catch that here than after shipping), and
# checks /api/health afterward so a bad deploy does not go unnoticed.
#
# Usage: ./scripts/deploy.ps1

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$appName = "tstky-voting"
$appUrl = "https://tstky-voting.fly.dev"

$flyctl = (Get-Command flyctl -ErrorAction SilentlyContinue).Source
if (-not $flyctl) { $flyctl = "$env:USERPROFILE\.fly\bin\flyctl.exe" }
if (-not (Test-Path $flyctl)) {
    Write-Error "flyctl not found at '$flyctl' or on PATH."
    exit 1
}

Write-Host "==> Checking required secrets" -ForegroundColor Cyan
$secretsOutput = & $flyctl secrets list -a $appName
# flyctl's table uses a box-drawing "│" column separator, but this console's
# OutputEncoding (often OEM/CP437 on Windows, never UTF-8) mangles that
# multi-byte character into garbage before PowerShell even sees the string -
# matching it directly (by literal char or code point) is not reliable here.
# Secret names are always UPPER_SNAKE_CASE at the start of the line, so pull
# that out directly instead of splitting on whatever comes after it.
$secretNames = $secretsOutput | ForEach-Object {
    if ($_ -match '^\s*([A-Za-z0-9_]+)\s') { $matches[1] }
} | Where-Object { $_ -and $_ -ne "NAME" }

$required = @("SESSION_SECRET", "ADMIN_STUB_KEY")
$missingRequired = $required | Where-Object { $secretNames -notcontains $_ }
if ($missingRequired) {
    Write-Error "Missing required secret(s): $($missingRequired -join ', '). Set them with:`n  & `"$flyctl`" secrets set <NAME>=<value> -a $appName`nThen re-run this script."
    exit 1
}

$emailVars = @("GMAIL_USER", "GMAIL_APP_PASSWORD")
$missingEmail = $emailVars | Where-Object { $secretNames -notcontains $_ }
if ($missingEmail) {
    Write-Warning "Email is not fully configured in production ($($missingEmail -join ', ') missing) - any action that needs to send mail will fail with a clear error (by design, rather than leaking tokens to logs). Fine if you are not ready for real email yet."
}

Push-Location $repoRoot
try {
    & $flyctl deploy --ha=false -a $appName
}
finally {
    Pop-Location
}

Write-Host "`n==> Checking /api/health" -ForegroundColor Cyan
try {
    $health = Invoke-RestMethod -Uri "$appUrl/api/health" -TimeoutSec 15
    if ($health.ok) {
        Write-Host "Healthy: $appUrl" -ForegroundColor Green
    }
    else {
        Write-Warning "Reached /api/health but it did not report ok: $($health | ConvertTo-Json -Compress)"
    }
}
catch {
    Write-Error "Deploy ran, but /api/health did not respond as expected: $_"
    exit 1
}
