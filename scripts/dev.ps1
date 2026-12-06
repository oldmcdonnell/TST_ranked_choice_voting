# Launches the backend and frontend dev servers, each in its own window,
# instead of needing two terminals open by hand.
#
# Clears ports 8787/5173 first if a previous (often forgotten, stray) dev
# server is still holding them - that's bitten us more than once: a
# leftover process keeps the port, the new one fails with EADDRINUSE, and
# it's not obvious why without checking.
#
# Usage: ./scripts/dev.ps1

# Only ever stops a process actually named "node" - both this app's backend
# and the Vite dev server run under node.exe, so that is what a leftover
# instance of either one looks like. Anything else holding the port is left
# alone and reported, rather than killed blind, in case it is unrelated.
function Clear-Port {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $conns) {
        $procId = $conn.OwningProcess
        if (-not $procId) { continue }
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -eq "node") {
            Write-Host "Port $Port is already in use by node (PID $procId) - stopping it."
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
        }
        elseif ($proc) {
            Write-Warning "Port $Port is in use by '$($proc.ProcessName)' (PID $procId), not node - leaving it alone. Free it yourself if this is a stray dev server under a different process name."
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
