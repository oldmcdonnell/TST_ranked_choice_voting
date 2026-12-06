# Deploys TST Kentucky to Fly.io.
#
# One Docker build (see ../Dockerfile) compiles the frontend and copies its
# static output into the backend's public/ folder, then runs a single
# Fastify server that serves both the API and the UI — so this one command
# deploys frontend and backend together. There is no separate frontend
# deploy step.
#
# Usage: ./scripts/deploy.ps1

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$appName = "tstky-voting"

$flyctl = (Get-Command flyctl -ErrorAction SilentlyContinue).Source
if (-not $flyctl) { $flyctl = "$env:USERPROFILE\.fly\bin\flyctl.exe" }
if (-not (Test-Path $flyctl)) {
    Write-Error "flyctl not found at '$flyctl' or on PATH."
    exit 1
}

Push-Location $repoRoot
try {
    & $flyctl deploy --ha=false -a $appName
}
finally {
    Pop-Location
}
