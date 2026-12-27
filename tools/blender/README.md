# 建模工具（tools/blender）

車身、輪圈、引擎和海灣環道的建築用 Blender 在背景建模，輸出成遊戲直接載入的二進位檔。模型檔已經放在 repo 裡，**只有改造型時才需要重跑**。

```bash
npm run forge              # 全部重建（約 1～2 分鐘）
npm run forge f458 nsx     # 只重建指定的車身時，其他車身不會保留，發布前請跑全部
node tools/blender/preview.js out.png            # 五台車總覽（用遊戲本身的材質）
node tools/blender/preview.js out.png high f458  # 單車特寫
node tools/blender/preview.js out.png high parts # 六種輪圈、六種引擎
```

需要 Blender 5.2 以上。Windows 會自動找 `C:\Program Files\Blender Foundation\`，其他位置用環境變數 `BLENDER` 指定。`preview.js` 預設用 Edge，可用 `BROWSER_CHANNEL` 換。

## 流程

1. `dump.js`：把 `car-bodies.js`、`car-wheels.js`、`car-engines.js` 的尺寸匯出成 JSON。
2. `cars.py`：切面放樣成一片曲面，零件用布林接上，燈和進氣口挖出燈殼、凹槽，再倒角、算法線與遮蔽。
3. `parts.py`：輪圈（桶身、外唇、輻條、輪轂融成一塊）與引擎。
4. `bay.py`：海灣的房子三款、小店、陽傘、碼頭、燈塔、修道院，尺寸對齊 `buildings.js`，遮蔽陰影烘進頂點色，打包成 `models/bay.bin`。
5. `forge.js`：串起上面三步，用 `write.js` 打包成 `public/games/kart/models/cars.bin`（精細版）與 `cars-low.bin`（手機版）。

材質編號表在 `public/games/kart/forged.js`，顏色對應在 `materials.js`。
