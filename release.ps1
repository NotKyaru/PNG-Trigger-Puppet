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

# The exe bundles other people's code: their licenses ask for their notices to travel with it.
# Pages: Vite lists what it bundled (build.license). Host: the .NET runtime packs and WebView2, at the versions published.
$assets = Get-Content -Raw "$PSScriptRoot\apps\host\obj\project.assets.json" | ConvertFrom-Json
$packages = @($assets.packageFolders.PSObject.Properties.Name)[0]
$deps = $assets.project.frameworks.PSObject.Properties.Value.downloadDependencies
function Package($name, $version) { Join-Path $packages "$($name.ToLowerInvariant())\$version" }
$runtime = ($deps | Where-Object name -eq 'Microsoft.NETCore.App.Runtime.win-x64').version.Trim('[]').Split(',')[0].Trim()
$desktop = ($deps | Where-Object name -eq 'Microsoft.WindowsDesktop.App.Runtime.win-x64').version.Trim('[]').Split(',')[0].Trim()
$webview = ($assets.libraries.PSObject.Properties.Name | Where-Object { $_ -like 'Microsoft.Web.WebView2/*' }).Split('/')[1]
$hostParts = @(
  @{ Title = ".NET runtime $runtime (MIT)"; Files = @((Package 'Microsoft.NETCore.App.Runtime.win-x64' $runtime) | ForEach-Object { "$_\LICENSE.TXT", "$_\THIRD-PARTY-NOTICES.TXT" }) },
  @{ Title = ".NET Windows Desktop runtime $desktop (MIT)"; Files = @("$(Package 'Microsoft.WindowsDesktop.App.Runtime.win-x64' $desktop)\LICENSE") },
  @{ Title = "Microsoft WebView2 SDK $webview"; Files = @((Package 'Microsoft.Web.WebView2' $webview) | ForEach-Object { "$_\LICENSE.txt", "$_\NOTICE.txt" }) }
)
$notices = [Text.StringBuilder]::new("Third-party notices`n===================`n`nPNGTriggerPuppet.exe includes the software below, each under its own license.`n`n")
$web = Get-Content -Raw "$PSScriptRoot\apps\web\dist\.vite\license.md"
[void]$notices.Append($web.Substring($web.IndexOf('## '))) # without Vite's own title
foreach ($part in $hostParts) {
  [void]$notices.Append("`n## $($part.Title)`n`n")
  foreach ($f in $part.Files) { [void]$notices.Append((Get-Content -Raw $f -ErrorAction Stop).Trim() + "`n`n") }
}
$notices.ToString() | Set-Content -Encoding utf8 (Join-Path $stage 'Third-party notices.txt')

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
