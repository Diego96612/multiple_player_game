# 派對主機一鍵啟動（Windows）：自動找區網 IP、用 Docker 啟動、打開主畫面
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

# 找有預設閘道、而且是啟用中的網卡（也就是正在上網的 Wi-Fi 或有線網路）
$cfg = Get-NetIPConfiguration |
  Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq 'Up' } |
  Select-Object -First 1
$ip = $null
if ($cfg) { $ip = ($cfg.IPv4Address | Select-Object -First 1).IPAddress }

if (-not $ip) {
  Write-Host '找不到區網 IP，手機可能需要在主畫面「掃不到？」裡手動改網址' -ForegroundColor Yellow
} else {
  $env:HOST_IP = $ip
  $env:PUBLIC_URL = "http://${ip}:$port"
  Write-Host "手機加入網址：$($env:PUBLIC_URL)" -ForegroundColor Green
}
$env:PORT = $port

docker compose up -d --build
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Docker 啟動失敗，請確認 Docker Desktop 已經打開' -ForegroundColor Red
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
