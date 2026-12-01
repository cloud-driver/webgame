# WebGPU Craft 完整測試與深度審查報告

- **測試目標網址**：https://esys.hasaki.idv.tw/webgame/ （已比對確認與本地專案 [index.html](file:///Users/justus581/Documents/webgame/index.html)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js) 完全一致，部署於 Cloudflare + GitHub Pages）
- **專案規模**：共 25 個檔案、12,834 行原生 ES Module + WebGPU / WGSL 程式碼（零外部框架依賴）
- **測試方法**：
  1. **實機瀏覽器動態測試（3 階段共 258 步）**：涵蓋桌面端（`1280×800`）、行動直向（`400×800` + `?touch=1`）、行動橫向（`844×390` + `?touch=1`）、生存/創造模式、戰鬥/墜落/溺水死亡復活、2×2 與 3×3 合成、耐久度歸零、存檔重整持久化與無障礙鍵盤導覽。
  2. **全模組靜態程式碼深度審查**：逐行檢視全部 25 個檔案之狀態機、物理碰撞、背包交易原子性、WebGPU 管線與 WGSL 著色器、區塊網格化（Greedy Meshing）、記憶體/VRAM 生命週期與邊界條件。

---

## 一、測試總覽與整體評價

> [!IMPORTANT]
> **核心亮點**：專案在零第三方引擎下完成了極高完成度的 WebGPU 體素沙盒，首次載入僅約 `3.26s`、全測試過程 **0 個 HTTP 4xx/5xx 失敗請求（除預設 `/favicon.ico` 404 外頁面引用的 50 個請求全數 200 OK）**、**0 個 Console Runtime Error**，且擁有太陽陰影貼圖、貪婪網格合併（Greedy Meshing）、水流細胞自動機、晝夜動態點光源與程序化合成音效。
> 然而透過邊界壓力測試與原始碼交叉追蹤，共發現 **6 項 P0 嚴重缺陷（Critical）**、**12 項 P1 高度缺陷（High）**、**13 項 P2 中度缺陷與效能瓶頸（Medium）** 及 **9 項 P3 體驗與架構優化項（Low）**。

### 實機測試截圖證據

````carousel
![日間創造模式：村莊建築、小地圖、3D 手持方塊與 144 FPS 除錯面板](/Users/justus581/.gemini/antigravity/brain/5ec0c385-a616-40d1-9ffe-d4c95a126275/browser_evidence/a5c123e4-2634-4e09-a5b8-464465ce24b1/final_step_47.png)
<!-- slide -->
![夜間生存模式：村民與雞隻互動、火把動態點光源、生命與飽食度狀態列](/Users/justus581/.gemini/antigravity/brain/5ec0c385-a616-40d1-9ffe-d4c95a126275/browser_evidence/a5c123e4-2634-4e09-a5b8-464465ce24b1/final_step_238.png)
<!-- slide -->
![行動裝置橫向 844×390 實測：背包頂部標題與關閉鈕 ✕ 遭裁切至 y = -98px 無法捲動關閉，且配方卡文字截斷](/Users/justus581/.gemini/antigravity/brain/5ec0c385-a616-40d1-9ffe-d4c95a126275/browser_evidence/a5c123e4-2634-4e09-a5b8-464465ce24b1/final_step_258.png)
````

---

## 二、功能模組實測結果矩陣

| 測試面向 | 測試項目 | 實測結果 | 備註與實測數據 |
| :--- | :--- | :---: | :--- |
| **載入與連線** | 首屏載入、HTTPS / 快取、WebGPU 初始化 | ✅ 通過 | HTTP `200`（首屏約 `3.26s`），成功啟用 `apple metal-3`，無 Console 報錯 |
| **選單與存檔** | 遊戲模式、種子碼套用/隨機、Cookie 授權存檔 | ⚠️ 部分異常 | 種子碼、座標、背包與方塊修改可持久化；**視野距離、FOV、晝夜速度重整後會重置**；重置世界無確認視窗 |
| **移動與物理** | WASD、衝刺、跳躍、創造飛行（`F`/`Space`/`C`） | ⚠️ 潛在風險 | 一般移動流暢；但高速墜落遇低幀率（`stepDt` 較大）時會觸發地板穿透/卡入地底 |
| **挖掘與放置** | 左鍵挖掘進度、工具耐久度損耗與歸零、右鍵放置、`Q` 吸取 | ⚠️ 部分異常 | 木劍耐久 `59 → 0` 歸零可正常移除；但**破壞花草/火把會扣工具耐久**，且**低階鎬挖高階礦石未減速卻直接不掉落** |
| **背包與合成** | `E` 2×2 合成、工作台 3×3（33 配方）、快捷合成、關閉退回物品 | ❌ 發現漏洞 | 一般合成與關閉退回正常；但 **`ESC` 無法關閉背包**、**滿格邊界可無限複製物品或吞吃材料** |
| **生存機制** | 墜落傷害、飢餓度/飽和度、進食回血、水下氧氣與溺水、死亡復活 | ⚠️ 部分異常 | 墜落（`9.6m → -6 HP`、`25.5m → 死亡`）、水下 10 氣泡耗盡溺水與蘋果進食均正常；但**死亡畫面重整後會變成 0 HP 活死人狀態** |
| **世界與實體** | 村莊傳送（`V`）、床睡眠跳過夜晚、火把光照、村民與夜間殭屍 | ⚠️ 部分異常 | 殭屍攻擊玩家扣 `3 HP`；但**殭屍追上村民後不會攻擊**、**水流沖走火把會殘留永久幽靈光源**、**可隔牆打怪/上船穿牆** |
| **行動端與 RWD** | 觸控搖桿（`?touch=1`）、直向 `400×800`、橫向 `844×390`、觸控筆電相容 | ❌ 嚴重阻斷 | **觸控筆電滑鼠完全失效**；**手機橫向 `844×390` 開啟選單/背包頂部溢位 `top: -144.5px / -98px` 導致無法點擊開始或關閉** |

---

## 三、關鍵 Bug 與修正項目清單（依優先級 P0 → P3）

### 🔴 P0 — 嚴重阻斷 / 複製漏洞 / 軟鎖死（Critical，建議最優先修正）

#### 1. 觸控螢幕筆電（Windows 2-in-1 / Surface / Chromebook）滑鼠與視角完全失效
- **位置**：[touchControls.js](file:///Users/justus581/Documents/webgame/src/ui/touchControls.js#L3-L10)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L208)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L940-L941)
- **原因**：`detectTouchDevice()` 只要偵測到 `navigator.maxTouchPoints > 0` 或 `'ontouchstart' in window` 即判定 `isTouch = true`。市面上大量具備觸控螢幕的 Windows 筆電與外接螢幕皆回報 `maxTouchPoints = 10`，導致 `requestLock()` 直接 `return`（無法鎖定滑鼠視角），且 `canvas` 的 `mousedown` 在 `if (!isPlaying || touchControls?.isTouch) return;` 直接被攔截，**滑鼠左右鍵挖掘、放置與轉頭完全失效**。此外，桌機窄視窗（`400×800`）模擬測試時因未觸發此旗標也不會顯示觸控鈕。
- **修正方式**：
  1. 初始偵測改以 `window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches`（搭配 `?touch=1` 強制參數）為主。
  2. 改為**動態輸入模式切換**：收到 `touchstart` 時啟用觸控介面，一旦偵測到真實滑鼠 `pointermove` / `pointerdown`（`e.pointerType === 'mouse'`）立即切回滑鼠模式並允許 Pointer Lock 與滑鼠點擊。

#### 2. 手機橫向模式（如 `844×390`）選單與背包頂部裁切鎖死（實機已重現）
- **位置**：[style.css](file:///Users/justus581/Documents/webgame/style.css#L235-L260)、[style.css](file:///Users/justus581/Documents/webgame/style.css#L772)、[style.css](file:///Users/justus581/Documents/webgame/style.css#L831-L835)
- **實測數據**：手機橫向（3D 沙盒最主要的雙拇指遊玩方向，寬度 `800px–932px` > `768px`）不會命中 `@media (max-width: 768px)`，因此 `.panel` 沒有 `max-height`。搭配 `.overlay` 的 `display: flex; align-items: center; overflow-y: auto;` 時：
  - 主選單 `.menu-panel` 實測 `top = -144.5px`，「開始探索 / 繼續遊戲」按鈕 `top = -40.5px, bottom = 9.5px`，幾乎完全超出螢幕頂端且 `scrollTop = 0` 無法往上捲動。
  - 背包 `.inventory-panel` 實測 `top = -98px`，標題與右上角 `✕`（`#btn-close-inv`）完全被裁切在螢幕上方；加上觸控介面無 `E` 鍵且 `Escape` 無法關閉背包，**玩家在橫向手機點開背包後將永久卡死在背包畫面中**。
  - 同理，直向 `400×800` 主選單底部按鈕（`y = 862px`）也會超出視窗底部。
- **修正方式**：
  1. 將 `.overlay` 的 `align-items: center` 改為 `align-items: safe center`（或移除 `align-items: center`，在 `.panel` 設定 `margin: auto`）。
  2. 直接在全域 `.panel` 加上 `max-height: calc(100dvh - 24px); overflow-y: auto;`。
  3. 將行動版 Media Query 擴充為 `@media (max-width: 768px), (max-height: 520px)`。

#### 3. 暫停或開啟背包期間被炸死會觸發永久軟鎖死（UI Soft-Lock）
- **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L222-L227)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1022-L1032)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1135)、[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L591-L594)
- **原因**：開啟背包（`E`）或暫停選單（`ESC`）時 `isPlaying = false`，但 `entities.update(...)` 仍每幀執行。若點燃的 TNT 在這 2 秒內爆炸炸死玩家（`player.dead = true`），死亡畫面觸發邏輯因包在 `if (isPlaying)` 內而**永遠不會顯示 `#death-overlay`**；此時點擊背包 `✕` 會隱藏背包，隨後 `onResumePlay()` 在 `if (player.dead) return;` 直接中止，導致所有介面隱藏、滑鼠鍵盤全部失效，遊戲完全卡死。
- **修正方式**：將 `if (player.dead && !wasDead)` 移出 `if (isPlaying)` 之外，一旦玩家死亡立即關閉背包（先退回合成格物品）與暫停選單，強制顯示 `#death-overlay`；同時在暫停選單開啟時暫停實體與世界模擬更新。

#### 4. Shift+點擊合成結果可「無限複製物品」（Item Duplication）
- **位置**：[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L429-L435)、[inventory.js](file:///Users/justus581/Documents/webgame/src/game/inventory.js#L104-L136)
- **原因**：`inventory.addItem(id, count)` 會在確定能否完全塞入前**直接原地修改現有堆疊**並回傳剩餘量 `rem`。當背包 35 格滿載、第 36 格有 `62` 個橡木木材時，在合成格放入 `1` 個橡木原木（產出 `×4`）並按住 `Shift` 點擊產出格：`addItem` 會把 `62` 補滿到 `64` 並回傳 `rem = 2`；接著 `hud.js:432` 判斷 `if (rem === 0)` 為 `false`，**跳過 `consumeOneSet()` 不消耗原木**，達成無限刷木材、木棒、火把、鐵錠、紅磚與玻璃。
- **修正方式**：在 `Inventory` 新增不修改狀態的 `canFitItem(id, count)` 方法；`Shift` 合成前先確認 `canFitItem` 為 `true` 才執行 `addItem` 與 `consumeOneSet()`。

#### 5. 高速墜落時垂直碰撞修正公式錯誤，導致玩家卡入實心方塊或穿牆
- **位置**：[player.js](file:///Users/justus581/Documents/webgame/src/player/player.js#L374-L386)（實體同見 [mobs.js](file:///Users/justus581/Documents/webgame/src/world/mobs.js#L695-L703)）
- **原因**：玩家終端下墜速度為 `-36 m/s`，單步 `stepDt` 上限 `0.05s`，單幀最大下移達 `-1.80` 格。當地面在 `by = 20`（頂面 `21.0`）、玩家從 `21.15` 落至 `ny = 19.71` 時，`Math.floor(ny) + 1.0001` 會將玩家座標設為 **`20.0001`（整整低了 1 格，直接埋進 `by = 20` 實心方塊內）**，導致 X/Z 軸永久碰撞鎖死；若下方 `by = 19` 為中空橋面/屋頂，按空白鍵跳躍還會觸發頭頂碰撞公式向下彈穿地板。
- **修正方式**：在垂直軸（或當 `|vel * stepDt| > 0.4` 時進行子步進 Sub-stepping）改為從上一幀無碰撞高度向下掃描第一個實心方塊頂面 `by + 1.0001`。

#### 6. Cookie 格式損毀時 `decodeURIComponent` 未捕獲例外，導致啟動直接崩潰白屏
- **位置**：[storage.js](file:///Users/justus581/Documents/webgame/src/game/storage.js#L8-L17)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L89)
- **原因**：`getCookie()` 未包裹 `try/catch` 即呼叫 `decodeURIComponent()`，且在 `main.js:89` 於綁定任何 UI 事件前同步執行。若瀏覽器殘留半截百分比編碼 Cookie，將拋出未捕獲的 `URIError` 使整個遊戲無法啟動。
- **修正方式**：在 `getCookie()` 內對 `decodeURIComponent` 加上 `try { ... } catch { return null; }`。

---

### 🟠 P1 — 重要功能缺陷 / 渲染錯誤 / 物品遺失 / VRAM 洩漏（High）

1. **死亡畫面重整網頁會變成「0 HP 活死人」且永遠無法自然回血**
   - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L93-L101)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1314-L1321)、[player.js](file:///Users/justus581/Documents/webgame/src/player/player.js#L478)
   - **說明**：死亡時（`health = 0`）重整分頁，`pagehide`/`beforeunload` 會將 `hp: 0` 寫入 Cookie；重載後 `player.dead` 為 `false` 但 `player.health = 0`，而回血條件要求 `this.health > 0`，形成 0 顆心卻活著且吃飽也無法回血的壞死狀態。應在載入 `savedMeta.health <= 0` 時自動執行重生或顯示死亡面板。
2. **多處背包滿載時「永久吞吃物品與水桶」**
   - **位置**：[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L464-L486)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L563-L577)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L730-L754)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1124-L1133)、[mobs.js](file:///Users/justus581/Documents/webgame/src/world/mobs.js#L862-L866)
   - **說明**：
     - **快捷配方吞材料**：36 格全滿且原木堆疊 `>= 2` 時點擊快捷合成「橡木木材 ×4」，會扣除 1 原木（未空出格子），`addItem` 失敗回傳值被忽略，4 個木材直接消失。
     - **堆疊空鐵桶裝水消失**：手持 2 個以上空鐵桶（`maxStack: 16`）且其餘格子全滿時對水按右鍵，水方塊與 1 個鐵桶同時消失卻拿不到水桶。
     - **世界最高/最低處倒水消失**：對 `y = 63` 頂面（`py = 64`）或 `y = 0` 倒水，`world.setWaterLevel` 回傳 `false`，但 `main.js:747` 未檢查回傳值便把水桶變成空桶。
     - **地面掉落物部分拾取刪除餘數**：撿起 `×2` 肉塊而背包堆疊為 `63/64` 時，`onPickupItem` 回傳 `true` 使 `mobs.js` 將整組掉落物 `splice` 刪除，多出的 1 個消失。
     - **開啟背包合成中重整分頁**：放入 `craftGrid` 或游標上的物品已從 `inventory.slots` 扣除，重整時 `beforeunload` 未先呼叫 `hud.returnCraftItemsToInventory()`，物品永久遺失。
3. **水體渲染管線開啟 `depthWriteEnabled: true` 加上貪婪網格剔除錯誤，導致水下玻璃與瀑布後方湖面完全隱形**
   - **位置**：[webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L282-L317)、[webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L689-L727)、[mesher.js](file:///Users/justus581/Documents/webgame/src/world/mesher.js#L288-L296)、[mesher.js](file:///Users/justus581/Documents/webgame/src/world/mesher.js#L373)
   - **說明**：
     - `waterPipeline` 由近到遠繪製並寫入深度緩衝，隨後繪製的 `transparentPipeline`（玻璃）因 `z_glass > z_water` 被硬體深度測試 100% 剔除，從水面上看水下玻璃完全消失；同理瀑布也會把後方的湖泊表面裁切成乾涸海底。
     - `mesher.js:294` 的 `if (liquid && isBlockSolid(neighbor)) return false;` 把緊貼玻璃（`GLASS`）與床（`BED`）的水面全部剔除，透過玻璃水族箱看水會變空氣破洞。
     - `mesher.js:373` 將水面頂部合併為 `4×4` 大格，但側面維持 `1×1` 小格，在頂點波浪正弦動畫下產生明顯的 T-junction 裂縫。
4. **低階鎬（如木鎬）挖掘鐵礦、鑽石礦與黑曜石「未觸發減速懲罰」，快速挖碎後直接不掉礦物**
   - **位置**：[items.js](file:///Users/justus581/Documents/webgame/src/game/items.js#L223-L231)
   - **說明**：第 225 行 `if (tool && tool.category === 'tool' && info.tool && tool.toolType === info.tool)` 未檢查 `(!info.minTier || tool.tier >= info.minTier)` 就直接給予 `mult = tool.speed`，導致第 227 行的 `else if` 等級檢查淪為死碼。玩家拿初始木鎬 1 秒就能挖爆鑽石礦卻拿不到任何掉落物。
5. **按 `ESC` 鍵無法關閉背包與 3×3 工作台視窗（實機已重現）**
   - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L352-L371)
   - **說明**：開啟背包時 `isPlaying` 為 `false`，導致第 352 行 `if (e.code === 'Escape' && isPlaying && !isLocked)` 不成立，違反桌面沙盒遊戲直覺。
6. **全域鍵盤監聽未過濾輸入框焦點（`KeyE` 與 `F3` 無條件 `preventDefault()`）**
   - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L345-L371)
   - **說明**：`window` 的 `keydown` 未檢查 `e.target` 是否為 `INPUT`/`TEXTAREA`/`SELECT` 便對 `KeyE` 與 `F3` 呼叫 `e.preventDefault()`，在實體鍵盤輸入種子碼（如 `seed`、`desert`）時會攔截預設字元輸入或誤觸除錯面板。
7. **`P` 鍵遊戲截圖在 WebGPU 下只會下載全黑/全透明空白圖片**
   - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L426-L437)
   - **說明**：WebGPU Swapchain 紋理在 `frame()` 結束呈現後即清空，於非同步 `keydown` 事件內直接呼叫 `canvas.toDataURL()` 只會讀到空緩衝區。需設 `pendingScreenshot = true`，在 `renderer.render(...)` 剛結束的同一幀同步區段內執行 `canvas.toBlob()`。
8. **點光源排序漏排（`<= 12` 盞燈時完全不排序）導致水岸火把不亮，且沖毀/敲掉的火把殘留永久「水下幽靈光源與火焰粒子」**
   - **位置**：[lights.js](file:///Users/justus581/Documents/webgame/src/renderer/lights.js#L67-L116)、[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L367-L380)、[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L488-L493)、[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L688-L697)
   - **說明**：
     - `WATER_SHADER` 只取前 4 盞最近點光源，但 `lights.js:114` 寫成 `if (list.length > 12) list.sort(...)`，當場上有 5～12 盞燈（村莊常態）時完全不排序，導致玩家剛插在水邊的火把排在陣列尾端，水面毫無反光。
     - 水流沖走火把（`persistSource = false`）、敲掉村莊預設火把後重整網頁、以及遠處區塊卸載時，`world.lightBlocks` 皆未刪除座標，產生看不見卻持續發光冒火花的幽靈火把與無上限 Map 洩漏。
9. **村莊傳送（`V` 鍵與觸控鈕）漏釋放 WebGPU 區塊緩衝區，造成永久 VRAM 記憶體洩漏**
   - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L416)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L929)
   - **說明**：此兩處呼叫 `world.updateLoadedChunks(tx, tz, 3, 64)` 時丟棄了回傳的 `unloaded` 陣列，未呼叫 `renderer.destroyChunkBuffers(ch)`，每次跨區傳送都會將數十個區塊的 `GPUBuffer` 永久遺留在顯示卡記憶體中。
10. **切換種子碼與重置世界未清除舊世界 `homeBedSpawn`、點燃中的 TNT、船隻與掉落物**
    - **位置**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L165-L188)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L244-L251)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L287-L291)
    - **說明**：在舊世界睡過床後切換隨機新世界，死亡復活仍會把玩家傳回舊世界的床座標（可能卡死在岩石或高空）；舊世界點燃的 TNT 也會在新世界爆炸留坑。且床被敲掉後 `onRespawn` 未檢查床是否仍存在。
11. **實體與戰鬥 AI 缺陷：隔牆打怪/隔牆上船穿牆、殭屍不攻擊村民、卸載區塊實體墜入虛空佔滿上限**
    - **位置**：[mobs.js](file:///Users/justus581/Documents/webgame/src/world/mobs.js#L300-L413)、[mobs.js](file:///Users/justus581/Documents/webgame/src/world/mobs.js#L464-L532)
    - **說明**：
      - `tryPunchMob` 與 `findBoatNearRay` 在方塊射線前執行且未比對實心牆壁距離，可隔著屋牆打死村民，甚至對牆後的船按右鍵直接穿牆瞬移。
      - 殭屍雖會追逐村民（`mobs.js:510`），但距離 `<= 1.35` 後缺少對村民扣血的分支，只會貼著村民發呆漫遊。
      - 視野距離設為 `3`（56 格）時，56～75 格內的動物與村民所在區塊未載入（回傳空氣），會墜入 `-Infinity` 卻因水平距離 `< 75` 永不銷毀，永久卡死全圖 20 隻生物與 4 名村民上限。
12. **缺少 WebGPU `device.lost` 錯誤恢復、超寬/高解析度螢幕超過 `8192` 紋理上限崩潰，以及 iOS Safari 音效中斷後永久無聲**
    - **位置**：[webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L81-L85)、[webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L427-L444)、[sound.js](file:///Users/justus581/Documents/webgame/src/audio/sound.js#L16-L31)
    - **說明**：未監聽 `device.lost`；`resize()` 未將 `canvas.width/height` 限制在 `device.limits.maxTextureDimension2D` 內；iOS Safari 鎖屏或切換 App 後 `AudioContext.state` 會變為 `'interrupted'`（程式碼只判斷 `=== 'suspended'`），導致返回後永久靜音。

---

### 🟡 P2 — 設定持久化 / 世界生成邊界 / 遊戲體驗修正（Medium）

1. **選單設定未持久化（實機已重現）**：「視野距離」（`renderDistance`）、「視角 FOV」（`fovDeg`）、「晝夜速度」（`timeSpeed`）與「音效開關」在重新整理網頁後全部恢復預設值，未一併存入 [storage.js](file:///Users/justus581/Documents/webgame/src/game/storage.js#L78-L122)。
2. **「重置世界修改」缺乏二次確認視窗（實機已重現）**：在 [hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L649-L654) 一鍵點擊即清空所有建築心血與背包，誤觸風險極高。
3. **洞穴跨區塊裁切產生平整石牆**：[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L745-L747) 洞穴早退邊界設為 `±32`，但隧道實際挖掘半徑達 `38.35` 格，導致洞穴延伸超過 32 格時在區塊交界處被一道垂直平整的石牆封死（應放寬為 `±42`）。
4. **初始區域 `(0, 0)` 洞穴與村莊落入負座標區域，造成懸空樹木與雙村莊重疊互切**：[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L232-L234) 與 [structures.js](file:///Users/justus581/Documents/webgame/src/world/structures.js#L36-L59) 在 `(0,0)` 產生的洞穴/村莊座標可能為負值（屬於 `-1` 區），使樹木避開檢查失效而懸空長在洞口上方，且可能與 `(0,-1)` 區村莊相撞。
5. **出生點 `getSpawnPoint()` 未避開樹幹、仙人掌與洞口**：[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L824-L838) 僅檢查地形高度，特定種子碼會讓玩家一開局卡在樹幹內無法移動，或直接掉進初始洞穴摔傷。
6. **重整網頁後人工瀑布凍結成空中單格水塊**：[world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L370-L380) 載入存檔水源（`level = 8`）與挖掘渠道時未呼叫 `scheduleWaterAround`，重整後瀑布下半部全部消失。
7. **破壞零硬度花草與火把會消耗武器/工具耐久度（實機已重現）**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L647-L652) 手持木劍在草地打怪或拆裝火把，每打掉一株草就扣 1 點耐久。
8. **乘船時生存狀態完全凍結，且低矮橋下按空白鍵下船會卡進天花板**：[player.js](file:///Users/justus581/Documents/webgame/src/player/player.js#L85)、[player.js](file:///Users/justus581/Documents/webgame/src/player/player.js#L299) 在船上提早 `return`，導致氧氣泡泡、回血與飢餓全部停擺；下船直傳 `b.y + 0.9` 未做碰撞檢查。
9. **世界底部 `y < 0` 無虛空傷害**：掉出世界或未載入區塊邊界後會永無止境自由落體至 `-Infinity`，無法觸發死亡重生。
10. **行動端觸控背包無法拆分堆疊或單格放置材料，且首次點擊物品會閃現於左上角 `(0, 0)`**：[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L326-L408)、[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L605-L610) 僅依賴滑鼠右鍵（`e.button === 2`）與 `mousemove`，觸控裝置無法將一整疊木材拆開擺入 2×2 / 3×3 合成格。
11. **`localStorage` 容量超限時靜默失敗卻顯示「💾 世界已儲存」假成功提示**：[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L147-L163) 忽略 `world.saveEdits()` 與 `inventory.save()` 的寫入失敗，僅憑 `< 500B` 的 Cookie 成功就回傳 `true`。
12. **爆炸粒子缺少垂直空氣阻力（`p.vy *= dragPow`）**：[particles.js](file:///Users/justus581/Documents/webgame/src/renderer/particles.js#L365-L368) 只對水平 `vx, vz` 施加阻力，導致 TNT 火球瞬間失去水平速度並筆直衝向天空成細長柱狀。
13. **WGSL 著色器浮點數編碼精度陷阱與 `normalize(0)` NaN 風險**：[shaders.js](file:///Users/justus581/Documents/webgame/src/renderer/shaders.js#L234-L238) 的 `floor(enc * 0.01)` 在 IEEE-754 `f32` 下當 `enc = 100.0` 時為 `0.99999976`（`floor` 變成 `0` 而非 `1`），且 `normalize(sunDir + viewDir)` 在背光對視角時會產生 `0/0 = NaN`；火把火焰方塊亦未在陰影 Pass 中跳過而投射出方形黑影。

---

### 🟢 P3 — 介面排版細節 / 視覺打磨 / 無障礙（Low）

1. **配方卡文字截斷與底部裁切（實機已重現）**：背包內「`橡木木材 (樺木) ×4`」被截斷為 `橡木木材 (樺...`，且底部列（`烤豬排`、`烤牛排`）在 `max-height: 158px` 容器邊緣被切半、缺乏捲動提示。
2. **文案不一致與孤字換行（實機已重現）**：
   - 主選單說明寫 `E 方塊圖鑑`、觸控鈕寫 `🎒 圖鑑`（且生存模式仍顯示無效的 `🕊️ 飛行` 按鈕），遊戲內 HUD 則寫 `E 背包/合成`。
   - `啟用合成音效` 容易誤解為「只有合成時才有音效」（實際上是全域程序化合成音效開關，建議改為 `啟用遊戲音效`）。
   - 主選單 `V 傳送村莊` 的「`莊`」字單獨換行（建議加上 `white-space: nowrap`）；`T` 鍵切換時段 Toast 顯示「`深夜`」但 HUD 顯示「`夜晚`」；死亡原因 `#death-reason` 無論摔死、淹死或被殭屍打死皆顯示同一句通用文字。
3. **手持模型與圖示渲染瑕疵（實機已重現）**：
   - [viewmodel.js](file:///Users/justus581/Documents/webgame/src/renderer/viewmodel.js#L146-L166)：手持蘋果/烤肉顯示為「紅磚牆方塊（`TEX.BRICKS`）」，手持鑽石/鐵錠/鐵桶顯示為「橡木板方塊」，手持花草顯示為頂面浮空的正方體。
   - [atlas.js](file:///Users/justus581/Documents/webgame/src/renderer/atlas.js#L644-L648)：`createBlockIcon` 使用 `source-over` 疊加黑色陰影，把玻璃透明區域染成混濁深灰色（應改用 `source-atop`），且床的圖示與碰撞箱為 `1×1×1` 全高正方體而非半高床鋪。
4. **小地圖缺色與非整數縮放閃爍**：[minimap.js](file:///Users/justus581/Documents/webgame/src/ui/minimap.js#L8-L29) 缺少工作台、煤礦、鐵礦、鑽石礦與基岩配色（全退回灰色），且 `73×73` 畫布縮放至 `136×136`（`1.863 px/格`）移動時會產生像素抖動（改為 `146×146` 即精確 `2×2 px/格`）。
5. **黃金錠（`ITEM.GOLD_INGOT`）孤立無配方**：[items.js](file:///Users/justus581/Documents/webgame/src/game/items.js#L59) 定義了黃金錠與圖示，但世界無金礦且合成表無金磚互轉配方。
6. **無障礙（Accessibility）改善**：[index.html](file:///Users/justus581/Documents/webgame/index.html#L56) 在含有 10 顆可聚焦 `<button>` 的 `#touch-controls` 上標註了 `aria-hidden="true"`（違反 WCAG 4.1.2）；`viewport` 鎖定了 `user-scalable=no`；各彈窗缺少 `role="dialog" aria-modal="true"`。

---

## 四、效能剖析與深度優化建議（Performance Optimization）

實機在 `1280×800`、視野距離 `5` 時平地可達 `60–144 FPS`，但在夜間村莊降至 `34–50 FPS`，拉到視野距離 `8`（`225` 區塊）時降至 `40–42 FPS`。經程式碼剖析，主要瓶頸如下：

| 優化項目 | 檔案位置 | 現況瓶頸分析 | 具體優化方案與預期收益 |
| :--- | :--- | :--- | :--- |
| **1. 區塊載入 `O(Edits × Chunks)` 字串切割與結構重複雜湊** | [world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L370-L380)、[structures.js](file:///Users/justus581/Documents/webgame/src/world/structures.js#L31-L83) | 每次生成單一區塊都會走訪全圖所有 `world.edits` 並執行 `key.split(',')`；且 `getVillageInRegion` 未快取，單一區塊生成重複計算 200+ 次多階 Perlin/FBM 雜訊。當玩家修改達 5,000 格時，傳送一次會同步配置 **32 萬個暫時陣列**造成明顯卡頓。 | 將 `edits` 改為雙層索引 `Map<chunkKey, Map<localIdx, blockId>>`（`O(1)` 查詢、零字串配置），並對 `getVillageInRegion` 與 `getCaveEntranceInRegion` 加上 `Map` 快取，**區塊生成速度可提升約 3～6 倍**。 |
| **2. 每幀 `GPUBuffer` 連續銷毀與重建風暴** | [webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L381-L421) | `uploadParticles` 與 `uploadEntities` 擴容時設為精確 `vertexData.byteLength` 而非 2 倍成長（`* 2`），當粒子超過 45 顆或實體超過 16 隻時，**連續每一幀都會觸發 `buffer.destroy()` + `device.createBuffer()`**；切換快捷欄也會每次銷毀重建 `handBuffer`。 | 改為幾何級數擴容 `Math.max(65536, capacity * 2, byteLength)` 並固定重用單一 `32 KB` 的 `handBuffer`，徹底消除戰鬥與爆炸時的 GPU 記憶體配置抖動。 |
| **3. 60–144 Hz 高頻 DOM 重排與背包重複渲染** | [main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1180)、[main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1235-L1253)、[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L123-L127)、[hud.js](file:///Users/justus581/Documents/webgame/src/ui/hud.js#L464-L469) | 每幀改寫帶 `backdrop-filter: blur(6px)` 的 `#debug-hud` 文字並讀取兩次 `canvas.clientWidth/Height`，強制觸發瀏覽器同步 Layout；點擊一次快捷合成更會連續重建整個背包 DOM **3 次**。 | 使用 `ResizeObserver` 快取畫布尺寸；將 `#debug-hud` 更新節流至 `4–5 Hz` 且隱藏時跳過；背包與快捷欄改為初始化建立一次節點後僅局部更新差異（Diff Patch）。 |
| **4. 切換分頁（Alt-Tab）過度銷毀全部區塊 GPU 緩衝區** | [main.js](file:///Users/justus581/Documents/webgame/src/main.js#L1279)、[webgpu.js](file:///Users/justus581/Documents/webgame/src/renderer/webgpu.js#L505-L529) | 短暫切分頁查資料即立刻銷毀全部（最高 675 個）區塊 `GPUBuffer`，切回時被迫在主執行緒重新計算網格；關閉分頁時還會連續同步執行 3 次 `JSON.stringify` 存檔。 | 切至背景時立即暫停 `requestAnimationFrame` 與音效，但將 VRAM 釋放延遲至背景停留超過 `45–60 秒` 後才執行；存檔加上 `dirty` 旗標避免重複序列化。 |
| **5. 粒子、實體網格與音效緩衝區的每幀 GC 配置** | [particles.js](file:///Users/justus581/Documents/webgame/src/renderer/particles.js#L25)、[mobs.js](file:///Users/justus581/Documents/webgame/src/world/mobs.js#L907-L996)、[sound.js](file:///Users/justus581/Documents/webgame/src/audio/sound.js#L39-L47) | 粒子過期使用 `shift()`/`splice()`（`O(N)` 搬移）；`mobs.buildMesh()` 每幀配置上百個 `[r,g,b]` 短命陣列；每次腳步/挖掘/爆炸音效都在主執行緒新建 `AudioBuffer` 並跑數萬次 `Math.pow`（連環 TNT 時還會嚴重爆音破音）。 | 粒子改用物件池 + `swap-and-pop`（`O(1)`）；實體顏色提升為模組級別常數；音效預先產生單一 1 秒白噪音 `AudioBuffer` 重複切片播放，並在總輸出加上 `DynamicsCompressorNode` 防止爆音。 |
| **6. 區塊生成與網格化移至 Web Worker** | [world.js](file:///Users/justus581/Documents/webgame/src/world/world.js#L241)、[mesher.js](file:///Users/justus581/Documents/webgame/src/world/mesher.js#L186) | 地形雜訊生成與貪婪網格化目前皆跑在主執行緒，高視野距離移動或傳送時容易擠壓 6.9ms（144Hz）幀預算。 | 將 `generateChunkTerrain` 與 `buildChunkMesh` 移入 1～2 個 Web Worker，透過 `Transferable` `ArrayBuffer` 傳回頂點資料由主執行緒上傳 WebGPU，可達成完全零掉幀的無縫區塊串流。 |

---

## 五、架構重構與工程演進藍圖

> [!TIP]
> 目前 [main.js](file:///Users/justus581/Documents/webgame/src/main.js)（1,326 行）單一閉包同時承載了狀態機、輸入快捷鍵、方塊挖掘/放置、水桶/床/船互動、TNT 爆炸、天空日夜計算與渲染迴圈，這也是導致「開啟背包/暫停時死亡軟鎖」與「跨種子碼狀態殘留」的主因。建議按以下四階段逐步收斂：

```mermaid
flowchart LR
  P0["階段一 P0 止血修正 (觸控筆電滑鼠 / 橫向RWD裁切 / 合成複製 / 死亡軟鎖 / 碰撞穿透)"] --> P1["階段二 P1 正確性與防漏 (背包溢出掉落 / 水與玻璃深度管線 / 鎬等級 / 光源排序與VRAM)"]
  P1 --> P2["階段三 P2 效能與持久化 (Edits雙層索引 / 村莊快取 / GPUBuffer倍增 / 設定存檔 / 音效緩衝)"]
  P2 --> P3["階段四 P3 架構解耦與打磨 (GameSession狀態機 / Worker網格化 / 觸控拆分UI / 無障礙)"]
```

### 建議模組職責拆分
1. **建立明確的 `GameSession` 狀態機**（`MENU | PLAYING | INVENTORY | SLEEPING | DEAD`）：統一控管模擬暫停、Pointer Lock 進出、`Escape` 鍵返回層級與世界重置清理（集中重置 `homeBedSpawn`、`entities.clear()`、`world.waterQueue`、`lights.flashes`）。
2. **將背包交易原子化下沉至 [inventory.js](file:///Users/justus581/Documents/webgame/src/game/inventory.js)**：提供 `canFitItem()`、`tryCraft()` 與統一的滿格溢出回呼 `onOverflowDrop(id, count)`，讓 UI 層（`hud.js`）不再直接操作 `inventory.slots` 陣列。
3. **集中管理方塊與物品視覺定義**：將小地圖顏色、手持 3D 模型樣式、破壞硬度與掉落規則統一收斂至資料表，避免新增方塊或物品時遺漏小地圖顏色或手持模型貼圖。
