# SessionStart hook (D-066): print session context so a session starts in the
# thread without a reading ritual. Read-only and offline - `git pull` stays a
# conscious /start step. Keep this file ASCII-only (PowerShell 5.1 reads .ps1 as ANSI).
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Continue'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..')
Set-Location $root
Write-Output '=== git status -sb (top 5) ==='
git status -sb 2>$null | Select-Object -First 5
Write-Output '=== git log --oneline -3 ==='
git log --oneline -3 2>$null
$handoff = Join-Path $root 'docs\SESSION_HANDOFF.md'
if (Test-Path -LiteralPath $handoff) {
  Write-Output '=== docs/SESSION_HANDOFF.md ==='
  Get-Content -LiteralPath $handoff -Encoding UTF8
}
Write-Output '=== Next: /start (mailbox -> machine profile -> git sync -> handoff -> docs) ==='
exit 0
