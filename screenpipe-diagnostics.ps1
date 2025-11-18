# screenpipe-diagnostics.ps1
# Run as Admin. Collects system + audio + toolchain info for ScreenPipe troubleshooting.

$out = [System.IO.Path]::Combine($env:TEMP, 'screenpipe-diagnostics.txt')
"ScreenPipe diagnostics - $(Get-Date)" | Out-File $out

"--- OS ---" | Out-File $out -Append
Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,OSArchitecture | Out-String | Out-File $out -Append

"--- Environment PATH (truncated) ---" | Out-File $out -Append
$env:PATH.Split(';') | Select-Object -First 50 | Out-String | Out-File $out -Append

"--- Important env vars ---" | Out-File $out -Append
'VCPKG_ROOT=' + ($env:VCPKG_ROOT) | Out-File $out -Append
'PKG_CONFIG_PATH=' + ($env:PKG_CONFIG_PATH) | Out-File $out -Append
'LIBCLANG_PATH=' + ($env:LIBCLANG_PATH) | Out-File $out -Append
'HOME=' + ($env:USERPROFILE) | Out-File $out -Append

"--- Installed programs (winget list top matches) ---" | Out-File $out -Append
Try { winget list --source msstore | Out-String | Out-File $out -Append } Catch {}

"--- Audio devices (Win32_SoundDevice) ---" | Out-File $out -Append
Get-CimInstance Win32_SoundDevice | Select-Object Name,Manufacturer,Status | Out-String | Out-File $out -Append

"--- PnP / audio devices (short) ---" | Out-File $out -Append
Try {
	$pnp = Get-PnpDevice -Status OK -ErrorAction SilentlyContinue | Where-Object { $_.Class -match 'Sound|Audio|Media|Display' }
	if ($pnp) { $pnp | Select-Object FriendlyName,InstanceId,Class | Out-String | Out-File $out -Append } else { 'No PnP devices matching audio class found' | Out-File $out -Append }
} Catch {
	'Get-PnpDevice not available or failed: ' + $_.Exception.Message | Out-File $out -Append
}

'--- Check for Stereo Mix / Loopback terms in Win32_SoundDevice ---' | Out-File $out -Append
Try {
	Get-CimInstance Win32_SoundDevice | Select-Object Name | Out-String | Select-String -Pattern 'Stereo|Mix|Loopback' -AllMatches | Out-File $out -Append
} Catch {
	'Win32_SoundDevice query failed: ' + $_.Exception.Message | Out-File $out -Append
}

"--- Running processes possibly using audio (8x8, Teams, Zoom etc) ---" | Out-File $out -Append
Try {
	Get-Process | Where-Object { $_.ProcessName -match '8x8|Zoom|Teams|discord|chrome|firefox|edge' } | Select-Object ProcessName,Id | Out-String | Out-File $out -Append
} Catch {
	'Get-Process failed: ' + $_.Exception.Message | Out-File $out -Append
}

"--- Check toolchain presence (Get-Command) ---" | Out-File $out -Append
Function WhichOrNot($name) {
	$c = Get-Command $name -ErrorAction SilentlyContinue
	if ($c) { return $c.Source } else { return 'not-found' }
}

'cargo: ' + (WhichOrNot 'cargo') | Out-File $out -Append
'rustup: ' + (WhichOrNot 'rustup') | Out-File $out -Append
'cl (MSVC): ' + (WhichOrNot 'cl') | Out-File $out -Append
'where cl.exe: ' + (WhichOrNot 'cl.exe') | Out-File $out -Append
'bun: ' + (WhichOrNot 'bun') | Out-File $out -Append
'node: ' + (WhichOrNot 'node') | Out-File $out -Append

"--- vcpkg / ffmpeg check ---" | Out-File $out -Append
if ($env:VCPKG_ROOT -and (Test-Path $env:VCPKG_ROOT)) { 'vcpkg exists: ' + $env:VCPKG_ROOT | Out-File $out -Append } else { 'vcpkg not found in VCPKG_ROOT or VCPKG_ROOT not set' | Out-File $out -Append }
# safe join: only if VCPKG_ROOT exists
if ($env:VCPKG_ROOT -and (Test-Path $env:VCPKG_ROOT)) { $ffmpegPkg = Join-Path $env:VCPKG_ROOT 'packages\\ffmpeg_x64-windows\\tools\\ffmpeg\\ffmpeg.exe' } else { $ffmpegPkg = $null }
'ffmpeg present: ' + (if ($ffmpegPkg) { Test-Path $ffmpegPkg } else { $false }) | Out-File $out -Append

"--- vcruntime check ---" | Out-File $out -Append
$sysvcr = 'C:\Windows\System32\vcruntime140.dll'
'vcruntime exists: ' + (Test-Path $sysvcr) | Out-File $out -Append

"--- screenpipe repo check (if cloned here) ---" | Out-File $out -Append
$cwd = Get-Location
If (Test-Path (Join-Path $cwd.Path 'Cargo.toml')) { 'repo present in cwd: ' + $cwd.Path | Out-File $out -Append } Else { 'repo not found at current location' | Out-File $out -Append }

"--- Gather recent EventLog entries for Application (last 200) ---" | Out-File $out -Append
Get-WinEvent -LogName Application -MaxEvents 200 | Select-Object TimeCreated,Id,LevelDisplayName,ProviderName,Message | Out-String | Out-File $out -Append

"--- End ---" | Out-File $out -Append

Write-Host "Diagnostics collected to: $out"
