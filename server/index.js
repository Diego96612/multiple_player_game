// 啟動入口：設定一律從環境變數讀取
import { existsSync } from 'node:fs';
import { createApp, lanAddresses } from './app.js';

const port = Number(process.env.PORT || 3000);
// REMOTE=1 才開通道用的連接埠（start 腳本拿到公開網址才會設）；沒設就跟以前一樣只有區網
const remote = process.env.REMOTE === '1';
const tunnelPort = remote ? Number(process.env.TUNNEL_PORT || 3001) : null;
const app = createApp({
  tunnelPort,
  port,
  host: process.env.HOST || '0.0.0.0',
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  hostIp: process.env.HOST_IP || '',
  maxPlayers: Number(process.env.MAX_PLAYERS || 0),
  log: (msg) => console.log(`[${new Date().toLocaleTimeString('zh-TW', { hour12: false })}] ${msg}`),
});

let actualPort;
try {
  actualPort = await app.start();
} catch (err) {
  if (err.code === 'EADDRINUSE') console.error(`連接埠 ${err.port ?? port} 已被其他程式使用，請關掉它或用 PORT（通道是 TUNNEL_PORT）環境變數換一個`);
  else console.error('啟動失敗：', err.message);
  process.exit(1);
}
const ips = existsSync('/.dockerenv') && !process.env.HOST_IP ? [] : lanAddresses(process.env.HOST_IP);
console.log('派對主機已啟動！');
console.log(`  主畫面（電腦/電視）：http://localhost:${actualPort}`);
for (const ip of ips) console.log(`  區網網址：http://${ip}:${actualPort}`);
if (process.env.PUBLIC_URL) console.log(`  手機加入網址：${process.env.PUBLIC_URL}`);
if (remote) console.log(`  外網已開啟：通道連接埠 ${app.tunnelPort()}（只在 Docker 內部網路），房間代碼 6 碼`);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    console.log('關閉中…');
    await app.stop();
    process.exit(0);
  });
}
