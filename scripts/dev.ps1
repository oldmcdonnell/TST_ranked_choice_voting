# Launches the backend and frontend dev servers, each in its own window,
# instead of needing two terminals open by hand.
#
# Clears ports 8787/5173 first if a previous (often forgotten, stray) dev
# server is still holding them - that's bitten us more than once: a
# leftover process keeps the port, the new one fails with EADDRINUSE, and
# it's not obvious why without checking.
#
# Usage: ./scripts/dev.ps1

function Clear-Port {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $conns) {
        $procId = $conn.OwningProcess
        if ($procId) {
            Write-Host "Port $Port is already in use by PID $procId - stopping it."
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        }
    }
}

Clear-Port -Port 8787
Clear-Port -Port 5173
Start-Sleep -Milliseconds 500 # give the OS a moment to actually free the ports

$repoRoot = Split-Path -Parent $PSScriptRoot

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$repoRoot\backend'; npm run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$repoRoot\frontend'; npm run dev"

Write-Host "Started two windows:"
Write-Host "  backend  -> http://localhost:8787"
Write-Host "  frontend -> http://localhost:5173"
