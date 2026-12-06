# Fast-forwards fly-deploy to match main, then pushes both to GitHub.
# Assumes you've already committed your changes on main - this script only
# handles keeping fly-deploy in step and pushing, the repeated manual step
# after every change this project's history needed.
#
# Refuses to run with uncommitted changes, or if origin/main has commits
# you don't have locally yet (pull/merge those first).
#
# Usage: ./scripts/sync-branches.ps1

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

Push-Location $repoRoot
try {
    $currentBranch = git rev-parse --abbrev-ref HEAD
    if ($currentBranch -ne "main") {
        Write-Error "You're on '$currentBranch', not 'main'. Switch first: git checkout main"
        exit 1
    }

    $status = git status --porcelain
    if ($status) {
        Write-Error "Working tree has uncommitted changes - commit or stash first:`n$status"
        exit 1
    }

    git fetch origin
    $behind = git log --oneline main..origin/main
    if ($behind) {
        Write-Error "origin/main has commits you don't have locally - pull/merge first:`n$behind"
        exit 1
    }

    git branch -f fly-deploy main
    git push origin main fly-deploy

    Write-Host "main and fly-deploy are in sync and pushed." -ForegroundColor Green
}
finally {
    Pop-Location
}
