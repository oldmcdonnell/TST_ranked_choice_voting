# Launches the backend and frontend dev servers, each in its own window,
# instead of needing two terminals open by hand.
#
# Usage: ./scripts/dev.ps1

$repoRoot = Split-Path -Parent $PSScriptRoot

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$repoRoot\backend'; npm run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$repoRoot\frontend'; npm run dev"

Write-Host "Started two windows:"
Write-Host "  backend  -> http://localhost:8787"
Write-Host "  frontend -> http://localhost:5173"
