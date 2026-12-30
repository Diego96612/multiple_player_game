// 檢查 Windows 一鍵啟動腳本（start.bat 會呼叫 start.ps1）的顯示卡設定：
// 雙顯卡筆電要先把瀏覽器設成高效能獨立顯卡，再打開主畫面
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bat = readFileSync(new URL('../../start.bat', import.meta.url), 'utf8');
const ps1 = readFileSync(new URL('../../start.ps1', import.meta.url), 'utf8');

test('start.bat 會執行 start.ps1', () => {
  assert.match(bat, /start\.ps1/);
});

test('偵測到 NVIDIA RTX 才把瀏覽器設成高效能顯示卡，寫在目前使用者的設定、不需要系統管理員', () => {
  assert.match(ps1, /Win32_VideoController/);
  assert.match(ps1, /'NVIDIA'/);
  assert.match(ps1, /'RTX'/);
  assert.match(ps1, /HKCU:\\Software\\Microsoft\\DirectX\\UserGpuPreferences/);
  assert.match(ps1, /GpuPreference=2;/);
  assert.doesNotMatch(ps1, /HKLM:/);
});

test('顯示卡設定在打開主畫面之前，而且出錯也不會擋住遊戲啟動', () => {
  const set = ps1.indexOf('try { Set-BrowserHighPerformance }');
  const open = ps1.indexOf('Start-Process "http://localhost:$port"');
  assert.ok(set > 0 && open > set);
  assert.match(ps1, /try \{ Set-BrowserHighPerformance \} catch \{/);
});

test('預設瀏覽器、Edge、Chrome 都會設定', () => {
  assert.match(ps1, /UrlAssociations\\http\\UserChoice/);
  assert.match(ps1, /msedge\.exe/);
  assert.match(ps1, /chrome\.exe/);
});

// ---------- 外網（手機用行動網路加入）----------
const stopBat = readFileSync(new URL('../../stop.bat', import.meta.url), 'utf8');
const compose = readFileSync(new URL('../../docker-compose.yml', import.meta.url), 'utf8');
const ps1Bytes = readFileSync(new URL('../../start.ps1', import.meta.url));

test('start.ps1 的編碼照舊：UTF-8 有 BOM（Windows PowerShell 5.1 才讀得懂中文）、LF 換行', () => {
  assert.deepEqual([...ps1Bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(!ps1Bytes.includes(0x0d), '沒有 CR');
  for (const f of ['../../start.bat', '../../stop.bat']) {
    const b = readFileSync(new URL(f, import.meta.url));
    assert.ok([...b].every((x) => x < 0x80), `${f} 維持純 ASCII`);
    assert.match(b.toString(), /\r\n/);
  }
});

test('start.bat 把參數交給 start.ps1；param 是第一個敘述', () => {
  assert.match(bat, /start\.ps1" %\*/);
  const firstCode = ps1.replace(/^\uFEFF/, '').split('\n').find((l) => l.trim() && !l.trim().startsWith('#'));
  assert.equal(firstCode.trim(), "param([string]$Mode = '')");
});

test('預設只用區域網、啟動時不詢問；外網要用參數或環境變數指定', () => {
  assert.doesNotMatch(ps1, /ReadKey|Read-Host|Read-RemoteChoice/);
  assert.match(ps1, /function Resolve-RemoteChoice \{[\s\S]*?\n  return \$false\r?\n\}/);
  assert.match(ps1, /'remote', 'on', 'yes', '1', '外網'/);
  assert.match(ps1, /'lan', 'off', 'no', '0', '區網'/);
  assert.match(ps1, /\$env:PARTY_REMOTE/);
});

test('開外網：先顯示提醒，從 metrics 的 /quicktunnel 讀網址，拿不到就說原因並退回區網', () => {
  const remind = ps1.indexOf('【提醒】遊戲會暫時有一個公開網址，拿到網址和房間代碼的人都能加入');
  const start = ps1.indexOf('$t = Start-Tunnel');
  assert.ok(remind > 0 && start > remind, '提醒在開通道之前');
  assert.match(ps1, /玩完請執行 stop\.bat/);
  assert.match(ps1, /http:\/\/127\.0\.0\.1:\$metricsPort\/quicktunnel/);
  assert.match(ps1, /\.trycloudflare\\\.com\$/);
  assert.match(ps1, /拿不到外網網址：\$\(\$t\.Reason\)/);
  assert.match(ps1, /已自動改用區網/);
  // 等網址有時間上限，不會卡住
  assert.match(ps1, /\$deadline = \(Get-Date\)\.AddSeconds\(\$tunnelWait\)/);
  assert.match(ps1, /-TimeoutSec 2/);
});

test('只用區域網或退回區網時會關掉上一次的通道；外網只有拿到網址才設 REMOTE=1', () => {
  assert.match(ps1, /function Stop-Tunnel[\s\S]*?'compose', '--profile', 'remote', 'rm', '--stop', '--force', 'tunnel'/);
  assert.match(ps1, /\} else \{\r?\n\s*# 只用區域網：確定上一次的通道已經關掉\r?\n\s*Stop-Tunnel/);
  assert.match(ps1, /if \(\$remote\) \{\r?\n\s*\$env:REMOTE = '1'\r?\n\s*\$env:PUBLIC_URL = \$remoteUrl/);
  assert.match(ps1, /\$env:REMOTE = ''/);
  assert.match(ps1, /Invoke-Docker @\('compose', 'up', '-d', 'multiple-player-game'\)/);
  // 原生指令的錯誤輸出不可以在 Stop 模式下變成例外
  assert.match(ps1, /function Invoke-Docker \{[\s\S]*?\$ErrorActionPreference = 'Continue'/);
});

test('start.ps1 沒有 PowerShell 7 才有的語法（需求方是 Windows PowerShell 5.1）', () => {
  const code = ps1.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.doesNotMatch(code, /\?\?|\?\.|&&|\|\|/, '沒有 ??、?.、&&、||');
  assert.doesNotMatch(code, /\s\?\s[^:]+\s:\s/, '沒有三元運算子');
  assert.doesNotMatch(code, /-Parallel|ConvertFrom-Json -AsHashtable/);
  // 括號成對
  for (const [a, b] of [['{', '}'], ['(', ')'], ['[', ']']]) {
    assert.equal(code.split(a).length, code.split(b).length, `${a}${b} 成對`);
  }
});

test('stop.bat 外網通道與遊戲都會關', () => {
  assert.match(stopBat, /docker compose --profile remote down/);
});

test('docker-compose：通道放在 remote 設定檔、映像釘版本、通道連接埠不對外', () => {
  assert.match(compose, /image: cloudflare\/cloudflared:\d{4}\.\d+\.\d+\n/);
  assert.doesNotMatch(compose, /cloudflared:latest/);
  assert.match(compose, /profiles: \["remote"\]/);
  assert.match(compose, /--url", "http:\/\/multiple-player-game:3001"/);
  assert.match(compose, /"127\.0\.0\.1:\$\{TUNNEL_METRICS_PORT:-20241\}:20241"/);
  assert.match(compose, /- REMOTE=\$\{REMOTE:-\}/);
  assert.doesNotMatch(compose, /^\s*- "[^"]*3001[^"]*"\s*$/m, '3001 不可以 publish');
  assert.doesNotMatch(compose, /trycloudflare\.com/, '通道網址不可寫進 repo');
});

test('同名的舊容器：建好新版、啟動之前移除，只移除別的資料夾啟動的；失敗時說真正的原因', () => {
  const order = ['Assert-Docker\n', 'docker compose build multiple-player-game', "Remove-OldContainer 'multiple-player-game'\n", "$up = Invoke-Docker @('compose', 'up'"].map((x) => ps1.lastIndexOf(x));
  assert.ok(order.every((x, i) => x > (order[i - 1] ?? 0)), `順序：${order}`);
  assert.match(ps1, /if \(\$from -eq \$PSScriptRoot\) \{ return \}/);
  assert.match(ps1, /port is already allocated/);
  assert.doesNotMatch(ps1, /Docker 啟動失敗，請確認 Docker Desktop 已經打開/);
  // Windows PowerShell 5.1 會吃掉傳給原生指令的雙引號
  for (const [, args] of ps1.matchAll(/Invoke-Docker @\(([^\n]*)\)/g)) assert.doesNotMatch(args, /"/, args);
});
