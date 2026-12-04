# Makes release\PNGTriggerPuppet-<version>.zip, ready to send: the app (one file, nothing to install) and a
# short read-me. Builds and tests first (build.ps1). The version is <Version> in apps/host/PNGTriggerPuppet.Host.csproj.
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot\build.ps1"

$version = (Get-Item "$PSScriptRoot\PNGTriggerPuppet.exe").VersionInfo.ProductVersion.Split('+')[0]
$out = "$PSScriptRoot\release"
$name = "PNGTriggerPuppet-$version"
$stage = Join-Path $out $name
if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force $stage | Out-Null
Copy-Item "$PSScriptRoot\PNGTriggerPuppet.exe" $stage
# the exe bundles the Nunito font; its license (SIL OFL) asks for its text to travel with it
Copy-Item "$PSScriptRoot\apps\web\node_modules\@fontsource-variable\nunito\LICENSE" (Join-Path $stage 'Nunito font license.txt')

@"
PNG-Trigger Puppet $version
$('=' * "PNG-Trigger Puppet $version".Length)

An animated model for streaming: it reacts to your keyboard, mouse and microphone,
and OBS shows it with a see-through background. Nothing to install.

1. Put PNGTriggerPuppet.exe in a folder it can stay in (Documents, for example) and double-click it.
2. If Windows says "Windows protected your PC": click "More info", then "Run anyway".
   It asks only once. If your antivirus asks, choose "Allow": the app reads key presses
   only to move the model and never sends anything off your PC.
3. The window opens. Add your model: "Open a model file..." (a .psd, .puppet or a few .png).
4. Keys, microphone and the OBS link are in the menu on the left.
   OBS: add a "Browser" source and paste the link from the OBS menu.

Closing the window keeps the app running next to the clock (tray icon).
Double-click the icon to open it again; right-click it and choose Quit to stop it.

Updating from an older version: right-click the old one's icon next to the clock and choose
Quit, then put the new PNGTriggerPuppet.exe in place of the old one. Your models and settings stay.

Step-by-step guide and answers to common problems: turn on "Advanced" (top right),
then press "ADVANCED GUIDE".

To remove the app: quit it, delete PNGTriggerPuppet.exe, and delete the folder
%APPDATA%\PNGTriggerPuppet (your models and settings live there).
"@ | Set-Content -Encoding utf8 (Join-Path $stage 'Read me first.txt')

$zip = Join-Path $out "$name.zip"
Compress-Archive -Path "$stage\*" -DestinationPath $zip -Force
Remove-Item -Recurse -Force $stage
"Release: $zip ({0:N1} MB)" -f ((Get-Item $zip).Length / 1MB)
