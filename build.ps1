# Builds PNGTriggerPuppet.exe in this folder: one self-contained file, nothing to install for streamers.
# Pages first (tested, type-checked), then the .exe that bakes them in.
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot\apps\web"
try {
  npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' }
  npm test; if ($LASTEXITCODE) { throw 'unit tests failed' }
  npm run check; if ($LASTEXITCODE) { throw 'type check failed' }
  npm run build; if ($LASTEXITCODE) { throw 'page build failed' }
} finally { Pop-Location }

dotnet publish "$PSScriptRoot\apps\host" -c Release -r win-x64 --self-contained `
  -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none `
  -o "$PSScriptRoot\apps\host\bin\publish"
if ($LASTEXITCODE) { throw 'dotnet publish failed' }
Copy-Item "$PSScriptRoot\apps\host\bin\publish\PNGTriggerPuppet.exe" "$PSScriptRoot\PNGTriggerPuppet.exe" -Force
if ((Get-Item "$PSScriptRoot\PNGTriggerPuppet.exe").Length -lt 30MB) { throw 'PNGTriggerPuppet.exe is not the self-contained single file' }
