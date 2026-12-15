# Smoke test: run while PNG-Trigger Puppet is running. Checks pages, the model/profile API, write protection,
# import/export, rebinding and the live stream. It presses F13 (does nothing on normal keyboards) and
# nudges the mouse 40 px and back. The models it imports are renamed, copied and sent to the Recycle Bin again.
$base = 'http://localhost:8765'
$failed = 0
function Check($name, $ok) { if ($ok) { "OK    $name" } else { "FAIL  $name"; $script:failed++ } }

Add-Type -AssemblyName System.Net.Http
if (-not ('PNGTriggerPuppetTest.Inject' -as [type])) {
  Add-Type -Name Inject -Namespace PNGTriggerPuppetTest -MemberDefinition @'
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
'@
}
$http = [Net.Http.HttpClient]::new()
function Request($method, $path, $origin, [byte[]]$body) {
  $req = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method), "$base$path")
  if ($origin) { $req.Headers.Add('Origin', $origin) }
  if ($body) { $req.Content = [Net.Http.ByteArrayContent]::new($body) }
  $http.SendAsync($req).Result
}
function Status($method, $path, $origin, [byte[]]$body) { [int](Request $method $path $origin $body).StatusCode }
function Text($r) { $r.Content.ReadAsStringAsync().Result }
function Utf8($s) { [Text.Encoding]::UTF8.GetBytes($s) }
function Snapshot { (curl.exe -s --max-time 1 "$base/events") -match '^data:' | Select-Object -First 1 | ForEach-Object { $_.Substring(6) | ConvertFrom-Json } }

# a fresh test copy (--data <empty folder>) has no model: bring a tiny one, removed again at the end
$own = $null
if (-not (Text (Request GET '/api/state') | ConvertFrom-Json).active.model) {
  $seed = Join-Path $env:TEMP "puppet-seed-$PID"; New-Item -ItemType Directory $seed -Force | Out-Null
  [IO.File]::WriteAllText("$seed\model.json", '{"format":"png-trigger-puppet/model","version":3,"name":"Smoke Model"}')
  Compress-Archive -Path "$seed\model.json" -DestinationPath "$seed\seed.zip"
  $own = (Text (Request PUT '/api/import' $base ([IO.File]::ReadAllBytes("$seed\seed.zip"))) | ConvertFrom-Json).id
  $null = Status POST '/api/activate' $base (Utf8 "{`"model`":`"$own`"}")
  Remove-Item -Recurse -Force $seed
}

# pages and reads
foreach ($p in '/', '/editor.html', '/model/model.json', '/profile.json', '/api/state') { Check "GET $p" ((Status GET $p) -eq 200) }
$state = Text (Request GET '/api/state') | ConvertFrom-Json
$startModel = $state.active.model
Check "state lists the active model ($startModel)" ($state.models.id -contains $startModel)
$model = Text (Request GET '/model/model.json') | ConvertFrom-Json
Check 'model.json has format + version 3 or 4' ($model.format -eq 'png-trigger-puppet/model' -and $model.version -in 3, 4) # 3: the seed above, never re-saved
Check 'profile.json has keys' ((Text (Request GET '/profile.json') | ConvertFrom-Json).keys.reload -gt 0)

# write protection and validation
$one = [byte[]](1)
Check 'PUT without Origin is refused' ((Status PUT '/model/x.png' $null $one) -eq 403)
Check 'PUT from another site is refused' ((Status PUT '/model/x.png' 'http://evil.com' $one) -eq 403)
Check 'PUT of a non-image is refused' ((Status PUT '/model/x.html' $base $one) -eq 400)
Check 'path tricks are refused' ((Status PUT '/model/..%5Cx.png' $base $one) -eq 400)
Check 'invalid model.json is refused' ((Status PUT '/model/model.json' $base (Utf8 '{"format":"nope"}')) -eq 400)
Check 'invalid profile is refused' ((Status PUT '/profile.json' $base (Utf8 '{"format":"png-trigger-puppet/profile"}')) -eq 400)
Check 'unknown model cannot be activated' ((Status POST '/api/activate' $base (Utf8 '{"model":"no-such-model"}')) -eq 404)

# export -> import -> activate -> back -> delete
$export = Request GET '/api/export'
$zip = $export.Content.ReadAsByteArrayAsync().Result
Check "export is a zip ($([math]::Round($zip.Length / 1KB)) KB)" ($export.StatusCode -eq 'OK' -and $zip[0] -eq 0x50 -and $zip[1] -eq 0x4B)
$imported = Text (Request PUT '/api/import' $base $zip) | ConvertFrom-Json
Check "import created model '$($imported.id)'" ([bool]$imported.id)
Check 'activate the imported model' ((Status POST '/api/activate' $base (Utf8 "{`"model`":`"$($imported.id)`"}")) -eq 200)
Check 'it is now active' ((Text (Request GET '/api/state') | ConvertFrom-Json).active.model -eq $imported.id)
Check 'switch back' ((Status POST '/api/activate' $base (Utf8 "{`"model`":`"$startModel`"}")) -eq 200)

# rename -> copy -> delete (to the Recycle Bin) the imported model
$renamed = Text (Request POST '/api/rename' $base (Utf8 "{`"model`":`"$($imported.id)`",`"name`":`"Smoke Renamed`"}")) | ConvertFrom-Json
Check 'rename changes the name people see' (($renamed.models | Where-Object id -eq $imported.id).name -eq 'Smoke Renamed')
$dup = Text (Request POST '/api/duplicate' $base (Utf8 "{`"model`":`"$($imported.id)`"}")) | ConvertFrom-Json
Check "copy made '$($dup.id)'" ($dup.id -eq 'smoke-renamed-copy')
foreach ($id in @($imported.id, $dup.id) | Where-Object { $_ }) { Check "delete $id" ((Status POST '/api/delete' $base (Utf8 "{`"model`":`"$id`"}")) -eq 200) }
Check 'deleted models are gone' (-not ((Text (Request GET '/api/state') | ConvertFrom-Json).models.id | Where-Object { $_ -in @($imported.id, $dup.id) }))
Check 'unknown model cannot be deleted' ((Status POST '/api/delete' $base (Utf8 '{"model":"no-such-model"}')) -eq 404)
Check 'rename needs a name' ((Status POST '/api/rename' $base (Utf8 "{`"model`":`"$startModel`",`"name`":`" `"}")) -eq 400)
Check 'theme must be dark or light' ((Status POST '/api/theme' $base (Utf8 '{"theme":"pink"}')) -eq 400)
Check 'not a zip is refused' ((Status PUT '/api/import' $base (Utf8 'hello')) -eq 400)

# a folder zipped in Explorer (files inside a subfolder) imports too
$tmp = Join-Path $env:TEMP "puppet-smoke-$PID"; New-Item -ItemType Directory "$tmp\My Folder" -Force | Out-Null
[IO.File]::WriteAllText("$tmp\My Folder\model.json", '{"format":"png-trigger-puppet/model","version":3,"name":"Zipped Folder"}')
Compress-Archive -Path "$tmp\My Folder" -DestinationPath "$tmp\pack.zip"
$fromFolder = Text (Request PUT '/api/import' $base ([IO.File]::ReadAllBytes("$tmp\pack.zip"))) | ConvertFrom-Json
Check "zipped folder imports as '$($fromFolder.id)'" ($fromFolder.id -eq 'zipped-folder')
if ($fromFolder.id) { Check "delete $($fromFolder.id)" ((Status POST '/api/delete' $base (Utf8 "{`"model`":`"$($fromFolder.id)`"}")) -eq 200) }

Remove-Item -Recurse -Force $tmp

# rebinding: ask for the next press, then press F13
$req = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, "$base/api/bind"); $req.Headers.Add('Origin', $base)
$bind = $http.SendAsync($req)
Start-Sleep -Milliseconds 300
[PNGTriggerPuppetTest.Inject]::keybd_event(0x7C, 0, 0, [UIntPtr]::Zero); [PNGTriggerPuppetTest.Inject]::keybd_event(0x7C, 0, 2, [UIntPtr]::Zero)
Check 'rebind reports F13' ((Text $bind.Result) -eq '{"vk":124}')

# live stream: mouse movement arrives, raw keys never do (only mapped actions)
$before = Snapshot
[PNGTriggerPuppetTest.Inject]::mouse_event(1, 40, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 100
$after = Snapshot
[PNGTriggerPuppetTest.Inject]::mouse_event(1, -40, 0, 0, [UIntPtr]::Zero)
Check "mouse movement arrives (x $($before.x) -> $($after.x))" ($after.x -ne $before.x)
Check 'stream carries actions only, never raw keys' (-not ($after.n.PSObject.Properties.Name -match '^\d+$'))

if ($own) { Check "delete the tiny model $own" ((Status POST '/api/delete' $base (Utf8 "{`"model`":`"$own`"}")) -eq 200) }

if ($failed) { "$failed check(s) failed"; exit 1 } else { 'All checks passed'; exit 0 } # exit 0: curl's expected timeout would leak as the exit code
