# 派對主機一鍵啟動（Windows）：自動找區網 IP、用 Docker 啟動、打開主畫面
# 用法：start.bat（只用區域網）、start.bat remote（開外網，手機可以用行動網路加入）
param([string]$Mode = '')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$port = if ($env:PORT) { $env:PORT } else { '3000' }

# 先確認顯示卡：雙顯卡筆電的瀏覽器常常預設跑在內顯上，畫面會卡、畫質上不去。
# 偵測到 NVIDIA RTX 獨立顯卡（例如 RTX 5070）時，把預設瀏覽器、Edge、Chrome 都設成「高效能」顯示卡。
# 寫的是目前使用者的 Windows 顯示卡偏好設定（等同「設定 → 系統 → 顯示器 → 顯示卡」），不需要系統管理員權限。
function Set-BrowserHighPerformance {
  $gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
  if ($gpus.Count -gt 0) { Write-Host "偵測到的顯示卡：$($gpus -join '、')" }
  $rtx = $gpus | Where-Object { $_ -match 'NVIDIA' -and $_ -match 'RTX' } | Select-Object -First 1
  if (-not $rtx) {
    Write-Host '沒有偵測到 NVIDIA RTX 顯示卡，瀏覽器維持 Windows 預設的顯示卡' -ForegroundColor Yellow
    return
  }

  $browsers = New-Object System.Collections.Generic.List[string]
  # 預設瀏覽器：從 http 的預設程式找出執行檔路徑
  $progId = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice' -ErrorAction SilentlyContinue).ProgId
  if ($progId) {
    $cmd = (Get-ItemProperty "Registry::HKEY_CLASSES_ROOT\$progId\shell\open\command" -ErrorAction SilentlyContinue).'(default)'
    if ($cmd -match '^\s*"([^"]+\.exe)"' -or $cmd -match '^\s*(\S+\.exe)') { $browsers.Add($Matches[1]) }
  }
  # 常見的 Edge、Chrome 安裝位置也一起設，換瀏覽器開也一樣
  foreach ($exe in @(
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
      "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")) {
    if ($exe -and (Test-Path $exe)) { $browsers.Add($exe) }
  }

  $key = 'HKCU:\Software\Microsoft\DirectX\UserGpuPreferences'
  if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }
  foreach ($exe in ($browsers | Select-Object -Unique)) {
    # GpuPreference=2 就是「高效能」
    Set-ItemProperty -Path $key -Name $exe -Value 'GpuPreference=2;'
    Write-Host "已把 $exe 設成高效能顯示卡（$rtx）" -ForegroundColor Green
  }
  if ($browsers.Count -eq 0) {
    Write-Host '找不到瀏覽器的執行檔，請手動到「設定 → 系統 → 顯示器 → 顯示卡」把瀏覽器設成高效能' -ForegroundColor Yellow
  } else {
    Write-Host '如果瀏覽器原本就開著，要整個關掉再重開才會換到獨立顯卡' -ForegroundColor Cyan
  }
}
try { Set-BrowserHighPerformance } catch {
  Write-Host "設定顯示卡偏好時出錯（不影響遊戲啟動）：$($_.Exception.Message)" -ForegroundColor Yellow
}

# ---------- 外網（手機用行動網路加入）----------
# 預設關閉、不會詢問。要開才用 start.bat remote，或環境變數 PARTY_REMOTE=1；start.bat lan 可以蓋過環境變數
$metricsPort = if ($env:TUNNEL_METRICS_PORT) { $env:TUNNEL_METRICS_PORT } else { '20241' }
$tunnelWait = if ($env:TUNNEL_WAIT) { [int]$env:TUNNEL_WAIT } else { 40 }

# 原生指令寫到錯誤輸出時，Windows PowerShell 5.1 在 Stop 模式會把它當成例外，所以這裡改用 Continue 並把輸出收起來
function Invoke-Docker {
  param([string[]]$DockerArgs)
  $ErrorActionPreference = 'Continue'
  try {
    $out = & docker @DockerArgs 2>&1 | ForEach-Object { "$_" }
    return [pscustomobject]@{ Code = $LASTEXITCODE; Output = ($out -join "`n") }
  } catch {
    return [pscustomobject]@{ Code = 1; Output = $_.Exception.Message }
  }
}

function Get-LastLines([string]$Text, [int]$Count = 3) {
  $lines = @($Text -split "`n" | Where-Object { $_.Trim() })
  if ($lines.Count -eq 0) { return '' }
  return ($lines | Select-Object -Last $Count) -join ' / '
}

# 關掉上一次的通道（沒開過也沒關係）
function Stop-Tunnel {
  Invoke-Docker @('compose', '--profile', 'remote', 'rm', '--stop', '--force', 'tunnel') | Out-Null
}

# Docker 有沒有在跑；沒有就直接說清楚，不要等到最後才失敗
function Assert-Docker {
  $r = Invoke-Docker @('version', '--format', '{{.Server.Version}}')
  if ($r.Code -eq 0) { return }
  Write-Host '連不到 Docker：請打開 Docker Desktop，等左下角出現 Engine running 再執行一次' -ForegroundColor Red
  Write-Host "Docker 的訊息：$(Get-LastLines $r.Output)" -ForegroundColor Yellow
  exit 1
}

# 容器名稱是固定的：從別的資料夾啟動過的舊版會占住名字，新版就開不起來，所以先移除（容器裡不存資料）。
# 同一個資料夾的交給 compose 自己更新，版本沒變時不會中斷正在玩的遊戲
function Remove-OldContainer([string]$Name) {
  # 參數裡不可以有雙引號：Windows PowerShell 5.1 傳給 docker 時會把它吃掉，所以整包標籤拿回來再取
  $r = Invoke-Docker @('container', 'inspect', '--format', '{{json .Config.Labels}}', $Name)
  if ($r.Code -ne 0) { return }
  $from = ($r.Output | ConvertFrom-Json).'com.docker.compose.project.working_dir'
  if ($from -eq $PSScriptRoot) { return }
  Write-Host "移除舊的容器 $Name（從 $from 啟動的）" -ForegroundColor Yellow
  $rm = Invoke-Docker @('rm', '--force', $Name)
  if ($rm.Code -ne 0) { Write-Host "移除失敗：$(Get-LastLines $rm.Output)" -ForegroundColor Red }
}

# 從 Docker 的訊息判斷失敗原因，附上原文
function Get-StartFailure([string]$Text) {
  $why = '請看下面 Docker 的訊息'
  if ($Text -match 'port is already allocated|address already in use|Ports are not available|forbidden by its access permissions') {
    $why = "連接埠 $port 被別的程式占用，請先關掉它，或在命令提示字元先執行 set PORT=3100 再執行 start.bat"
  } elseif ($Text -match 'is already in use by container') {
    $why = '有同名的舊容器移除不掉，請在 Docker Desktop 的 Containers 頁刪除它'
  }
  return "啟動失敗：$why`n$(Get-LastLines $Text)"
}

# 參數優先，其次環境變數，都沒有就只用區域網
function Resolve-RemoteChoice {
  $want = "$Mode".Trim().ToLower()
  if ($want -in @('remote', 'on', 'yes', '1', '外網')) { return $true }
  if ($want -in @('lan', 'off', 'no', '0', '區網')) { return $false }
  $envWant = "$env:PARTY_REMOTE".Trim().ToLower()
  if ($envWant -in @('1', 'yes', 'on', 'true')) { return $true }
  if ($envWant -in @('0', 'no', 'off', 'false')) { return $false }
  return $false
}

# 開通道並從 cloudflared 的 metrics（/quicktunnel）讀公開網址；拿不到就回傳原因
function Start-Tunnel {
  $r = Invoke-Docker @('compose', '--profile', 'remote', 'up', '-d', 'tunnel')
  if ($r.Code -ne 0) {
    return @{ Url = ''; Reason = "通道程式啟動失敗，可能是沒有網路、下載不到 cloudflared 映像，或 Docker Desktop 沒打開（$(Get-LastLines $r.Output)）" }
  }
  Write-Host "正在向 Cloudflare 要公開網址，最多等 $tunnelWait 秒…" -ForegroundColor Cyan
  $answered = $false
  $deadline = (Get-Date).AddSeconds($tunnelWait)
  while ((Get-Date) -lt $deadline) {
    try {
      $q = Invoke-RestMethod -UseBasicParsing -Uri "http://127.0.0.1:$metricsPort/quicktunnel" -TimeoutSec 2
      $answered = $true
      $h = "$($q.hostname)".Trim().ToLower()
      if ($h -match '^[a-z0-9-]+\.trycloudflare\.com$') { return @{ Url = "https://$h"; Reason = '' } }
    } catch { }
    Start-Sleep -Seconds 1
  }
  $logs = Get-LastLines (Invoke-Docker @('compose', '--profile', 'remote', 'logs', '--no-color', '--tail', '20', 'tunnel')).Output
  if ($answered) {
    return @{ Url = ''; Reason = "Cloudflare 在 $tunnelWait 秒內沒有配給公開網址，可能是 Cloudflare 暫時不能用、或這個網路擋住了 Cloudflare（$logs）" }
  }
  return @{ Url = ''; Reason = "通道程式在 $tunnelWait 秒內沒有回應，可能是連接埠 $metricsPort 被別的程式占用（$logs）" }
}

Assert-Docker
Remove-OldContainer 'multiple-player-game-tunnel'

$remote = Resolve-RemoteChoice
$remoteUrl = ''
if ($remote) {
  Write-Host ''
  Write-Host '【提醒】遊戲會暫時有一個公開網址，拿到網址和房間代碼的人都能加入。' -ForegroundColor Yellow
  Write-Host '        房間代碼會加長到 6 碼，錯太多次會被擋；玩完請執行 stop.bat 關掉。' -ForegroundColor Yellow
  Write-Host '        Cloudflare 的免帳號通道只供測試使用，不保證一直能用。' -ForegroundColor Yellow
  $t = Start-Tunnel
  if ($t.Url) {
    $remoteUrl = $t.Url
  } else {
    Write-Host "拿不到外網網址：$($t.Reason)" -ForegroundColor Red
    Write-Host '已自動改用區網：手機要連同一個 Wi-Fi。' -ForegroundColor Yellow
    Stop-Tunnel
    $remote = $false
  }
} else {
  # 只用區域網：確定上一次的通道已經關掉
  Stop-Tunnel
}

# 找有預設閘道、而且是啟用中的網卡（也就是正在上網的 Wi-Fi 或有線網路）
$cfg = Get-NetIPConfiguration |
  Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
  Select-Object -First 1
$ip = $null
if ($cfg) { $ip = ($cfg.IPv4Address | Select-Object -First 1).IPAddress }

if (-not $ip) {
  Write-Host '找不到區網 IP，手機可能需要在主畫面「掃不到？」裡手動改網址' -ForegroundColor Yellow
  $env:PUBLIC_URL = ''
} else {
  $env:HOST_IP = $ip
  $env:PUBLIC_URL = "http://${ip}:$port"
  Write-Host "區網加入網址：$($env:PUBLIC_URL)" -ForegroundColor Green
}
if ($remote) {
  $env:REMOTE = '1'
  $env:PUBLIC_URL = $remoteUrl
  Write-Host "外網已開啟，手機加入網址：$remoteUrl（每次啟動都不同）" -ForegroundColor Green
} else {
  $env:REMOTE = ''
}
$env:PORT = $port

# 先建好新版再移除舊容器：建立失敗時，舊的還能繼續玩
docker compose build multiple-player-game
if ($LASTEXITCODE -ne 0) {
  Write-Host '建立遊戲映像失敗，原因在上面最後幾行（第一次建立要有網路）' -ForegroundColor Red
  if ($remote) { Stop-Tunnel }
  exit 1
}
Remove-OldContainer 'multiple-player-game'
$up = Invoke-Docker @('compose', 'up', '-d', 'multiple-player-game')
if ($up.Code -ne 0) {
  Write-Host (Get-StartFailure $up.Output) -ForegroundColor Red
  if ($remote) { Stop-Tunnel }
  exit 1
}

# 等伺服器準備好
for ($i = 0; $i -lt 30; $i++) {
  try {
    Invoke-WebRequest -UseBasicParsing "http://localhost:$port/healthz" -TimeoutSec 2 | Out-Null
    break
  } catch { Start-Sleep -Seconds 1 }
}

Start-Process "http://localhost:$port"
Write-Host '主畫面已打開，按 F11 或右上角「全螢幕」效果更好。要關閉請執行 stop.bat' -ForegroundColor Cyan
if ($remote) { Write-Host '外網開著，玩完請一定要執行 stop.bat，公開網址才會關掉' -ForegroundColor Yellow }
