$ErrorActionPreference = "Stop"
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location -LiteralPath $projectRoot

$nodeVersion = "24.22.3"
$nodeArchiveName = "node-v$nodeVersion-win-x64.zip"
$nodeArchiveUrl = "https://nodejs.org/dist/v$nodeVersion/$nodeArchiveName"
$nodeArchiveSha256 = "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"
$downloadsDirectory = Join-Path $projectRoot "build\downloads"
$nodeArchive = Join-Path $downloadsDirectory $nodeArchiveName
$nodeDirectory = Join-Path $projectRoot "build\node-v$nodeVersion-win-x64"
New-Item -ItemType Directory -Force -Path $downloadsDirectory | Out-Null

function Get-Sha256([string]$filePath) {
  $stream = [System.IO.File]::OpenRead($filePath)
  $sha256 = [System.Security.Cryptography.SHA256]::Create()
  try {
    return ([BitConverter]::ToString($sha256.ComputeHash($stream))).Replace("-", "").ToLowerInvariant()
  }
  finally {
    $sha256.Dispose()
    $stream.Dispose()
  }
}

$downloadIsValid = $false
if (Test-Path -LiteralPath $nodeArchive) {
  $downloadIsValid = (Get-Sha256 $nodeArchive) -eq $nodeArchiveSha256
}
if (-not $downloadIsValid) {
  Remove-Item -LiteralPath $nodeArchive -Force -ErrorAction SilentlyContinue
  Invoke-WebRequest -Uri $nodeArchiveUrl -OutFile $nodeArchive
}
$actualArchiveSha256 = Get-Sha256 $nodeArchive
if ($actualArchiveSha256 -ne $nodeArchiveSha256) {
  throw "Node.js archive checksum mismatch. Expected $nodeArchiveSha256, got $actualArchiveSha256."
}

$expectedNodeDirectory = Join-Path $nodeDirectory "node-v$nodeVersion-win-x64"
$runtimePath = Join-Path $expectedNodeDirectory "node.exe"
if (-not (Test-Path -LiteralPath $runtimePath)) {
  Expand-Archive -LiteralPath $nodeArchive -DestinationPath $nodeDirectory -Force
}
if (-not (Test-Path -LiteralPath $runtimePath)) {
  throw "The verified Node.js archive did not contain the expected node.exe."
}
$runtimeVersion = (& $runtimePath --version).Trim()
if ($LASTEXITCODE -ne 0 -or $runtimeVersion -ne "v$nodeVersion") {
  throw "Unexpected packaged Node runtime version: $runtimeVersion. Expected v$nodeVersion."
}

$appRuntime = Join-Path $projectRoot "build\app-runtime\bin"
New-Item -ItemType Directory -Force -Path $appRuntime | Out-Null
Copy-Item -LiteralPath $runtimePath -Destination (Join-Path $appRuntime "node.exe") -Force
$license = Join-Path $expectedNodeDirectory "LICENSE"
if (-not (Test-Path -LiteralPath $license)) { throw "Node.js license file is missing from the verified distribution." }
Copy-Item -LiteralPath $license -Destination (Join-Path $projectRoot "build\app-runtime\NODE-LICENSE.txt") -Force

npm run build
if ($LASTEXITCODE -ne 0) { throw "Electron app build failed." }

node scripts/apply-nsis-uninstaller-workaround.mjs
if ($LASTEXITCODE -ne 0) { throw "Could not apply the pinned electron-builder NSIS workaround." }

npx electron-builder --config electron-builder.config.mjs --win nsis --x64
if ($LASTEXITCODE -ne 0) { throw "Windows installer packaging failed." }

$artifact = Get-ChildItem -LiteralPath (Join-Path $projectRoot "release") -Filter "MicroLink-*-setup-x64.exe" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $artifact) { throw "Packaging finished but no Windows x64 installer was found." }
Write-Host "Windows installer created: $($artifact.FullName)"
# Workspace sandboxes may mark generated files Low integrity. NSIS then cannot
# write its extraction payload to the user's normal Medium-integrity %TEMP%.
& icacls.exe $artifact.FullName /setintegritylevel Medium | Out-Host
if ($LASTEXITCODE -ne 0) { throw "Could not set the installer integrity level to Medium." }
$artifactHash = Get-Sha256 $artifact.FullName
Set-Content -LiteralPath "$($artifact.FullName).sha256" -Value "$artifactHash  $($artifact.Name)" -Encoding ascii
$electronVersion = (node -p "require('./node_modules/electron/package.json').version").Trim()
$builderVersion = (node -p "require('./node_modules/electron-builder/package.json').version").Trim()
$lockHash = Get-Sha256 (Join-Path $projectRoot "package-lock.json")
@(
  "Product: MicroLink"
  "Version: $((Get-Content (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version)"
  "Target: Windows x64 NSIS"
  "Node.js: $runtimeVersion"
  "Electron: $electronVersion"
  "electron-builder: $builderVersion"
  "package-lock.json SHA-256: $lockHash"
  "Node.js distribution SHA-256: $actualArchiveSha256"
  "Installer SHA-256: $artifactHash"
) | Set-Content -LiteralPath "$($artifact.FullName).build-info.txt" -Encoding utf8
Write-Host "SHA-256: $artifactHash"
