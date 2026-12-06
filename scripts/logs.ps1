# Tails production logs on Fly (Ctrl+C to stop) - e.g. to catch a "MOCK
# EMAIL" block, or see what an admin action actually did server-side.
#
# Usage: ./scripts/logs.ps1

$appName = "tstky-voting"

$flyctl = (Get-Command flyctl -ErrorAction SilentlyContinue).Source
if (-not $flyctl) { $flyctl = "$env:USERPROFILE\.fly\bin\flyctl.exe" }
if (-not (Test-Path $flyctl)) {
    Write-Error "flyctl not found at '$flyctl' or on PATH."
    exit 1
}

& $flyctl logs -a $appName
