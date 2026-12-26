# Tab Buddy tower setup. Run by setup_tower.bat.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$local = 'http://127.0.0.1:8770'

Write-Host ''
Write-Host '1. Making Tab Buddy start when Windows starts...'
$startup = [Environment]::GetFolderPath('Startup')
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut((Join-Path $startup 'Tab Buddy.lnk'))
$lnk.TargetPath = Join-Path $root 'start_tabbuddy.bat'
$lnk.WorkingDirectory = $root
$lnk.WindowStyle = 7
$lnk.Description = 'Tab Buddy shared song library'
$lnk.Save()
Write-Host '   Done. It starts minimized each time you sign in to Windows.'

Write-Host ''
Write-Host '2. Starting Tab Buddy now...'
$listening = Get-NetTCPConnection -LocalPort 8770 -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  Write-Host '   It was already running.'
} else {
  Start-Process -FilePath (Join-Path $root 'start_tabbuddy.bat') -WorkingDirectory $root -WindowStyle Minimized
  Start-Sleep -Seconds 3
  Write-Host '   Started (minimized on the taskbar).'
}

Write-Host ''
Write-Host '3. Giving it a secure address on your Tailscale network...'
$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe' }
if (-not (Test-Path $ts)) {
  Write-Host '   Tailscale isn''t installed here, so phones can''t reach Tab Buddy yet.'
  Write-Host '   On this computer it still works at http://localhost:8770/'
  exit 0
}
$status = ((& $ts status --json) -join "`n") | ConvertFrom-Json
$dns = "$($status.Self.DNSName)".TrimEnd('.')
if (-not $dns) {
  Write-Host '   Tailscale isn''t connected. Open Tailscale, sign in, then run setup_tower.bat again.'
  exit 0
}
# Use port 8444, or the next free one if something else already uses it.
$serve = $null
try { $serve = ((& $ts serve status --json 2>$null) -join "`n") | ConvertFrom-Json } catch { }
$port = $null
foreach ($p in 8444..8450) {
  $web = $null
  if ($serve -and $serve.Web) { $web = $serve.Web."$($dns):$p" }
  if (-not $web) { $port = $p; break }
  $proxy = $web.Handlers.'/'.Proxy
  if ($proxy -and $proxy -like '*127.0.0.1:8770*') { $port = $p; break }
}
if (-not $port) { Write-Host '   Ports 8444 to 8450 are all in use by other Tailscale addresses.'; exit 1 }
$ErrorActionPreference = 'Continue'
$out = & $ts serve --bg --https=$port $local 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host '   Tailscale said:'
  $out | ForEach-Object { Write-Host "   $_" }
  Write-Host ''
  Write-Host '   If it mentions HTTPS, turn on HTTPS Certificates on the DNS page of the Tailscale admin console,'
  Write-Host '   then run setup_tower.bat again. If it mentions access, right-click setup_tower.bat and pick'
  Write-Host '   Run as administrator.'
  exit 1
}
$url = "https://$($dns):$port/"
Set-Content -Path (Join-Path $root 'tower-address.txt') -Value $url
Write-Host ''
Write-Host '   All set. Open this on every phone and computer in Chrome (Tailscale has to be on):'
Write-Host ''
Write-Host "      $url" -ForegroundColor Green
Write-Host ''
Write-Host '   The address is also saved in tower-address.txt in this folder.'
Write-Host "   Drop tab files into $(Join-Path $root 'songs') and they show up for everyone."
Start-Process $url
