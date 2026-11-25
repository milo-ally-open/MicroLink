# Electron runs at Low integrity in the development sandbox, so it cannot write
# the user's Downloads folder, which has a higher mandatory label. Lowering that
# label is what lets the in-app browser save downloads to the real Downloads
# folder. Idempotent; run from an elevated terminal.
#
#   npm run fix:downloads
#
# To undo: icacls "$env:USERPROFILE\Downloads" /setintegritylevel (OI)(CI)Medium
$downloads = Join-Path $env:USERPROFILE 'Downloads'
if (-not (Test-Path $downloads)) {
  throw "Downloads folder not found: $downloads"
}
Write-Output "Setting the integrity label of $downloads to Low ..."
icacls $downloads /setintegritylevel "(OI)(CI)Low"
if ($LASTEXITCODE -ne 0) {
  throw "icacls failed with exit code $LASTEXITCODE"
}
Write-Output "Done. MicroLink can now write downloads to $downloads."
