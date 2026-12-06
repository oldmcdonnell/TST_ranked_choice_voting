# Generates a fresh random ADMIN_STUB_KEY and prints what to do with it.
# Does NOT set it anywhere itself - rotating a live secret stays a
# deliberate, manual step; this just saves hand-writing the command.
#
# Usage: ./scripts/new-admin-key.ps1

$rng = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
$bytes = New-Object byte[] 24
$rng.GetBytes($bytes)
$key = [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_').Replace('=', '')

Write-Host "New admin key:"
Write-Host "  $key" -ForegroundColor Yellow
Write-Host ""
Write-Host "For local testing, put this in backend\.env:"
Write-Host "  ADMIN_STUB_KEY=$key"
Write-Host ""
Write-Host "To set it on production, run:"
Write-Host "  & `"`$env:USERPROFILE\.fly\bin\flyctl.exe`" secrets set ADMIN_STUB_KEY=$key -a tstky-voting"
