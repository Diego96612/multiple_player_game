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
