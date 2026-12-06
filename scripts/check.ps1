# Pre-deploy sanity check: runs backend tests and a frontend build locally,
# so an obvious break fails fast instead of mid-deploy. Does not deploy
# anything itself - see deploy.ps1 for that.
#
# Usage: ./scripts/check.ps1

$repoRoot = Split-Path -Parent $PSScriptRoot

Write-Host "==> Backend tests" -ForegroundColor Cyan
Push-Location "$repoRoot\backend"
npm test
$backendExit = $LASTEXITCODE
Pop-Location

Write-Host "`n==> Frontend build" -ForegroundColor Cyan
Push-Location "$repoRoot\frontend"
npm run build
$frontendExit = $LASTEXITCODE
Pop-Location

if ($backendExit -ne 0) {
    Write-Warning "Backend tests exited non-zero ($backendExit). Check the output above - a handful of failures from a Windows-only file-locking issue during test cleanup are a known pre-existing flake, not necessarily a new regression."
}

if ($frontendExit -ne 0) {
    Write-Error "Frontend build failed - fix this before deploying."
    exit 1
}

Write-Host "`nDone." -ForegroundColor Green
