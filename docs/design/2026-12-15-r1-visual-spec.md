# 班聯網（ComClass）R1 視覺與樣式規格（M7.8-A）

> **文件定位**：R1（M7.8-A 第一波）前端介面的**逐頁視覺、樣式與互動規格**。本文件只寫規格，不含 React 程式碼；實作由 `minimax-m3.1` 依本規格進行。
> **權威順序（衝突時由上而下）**：
> 1. [2026-12-15-ui-ux-ssot.md](./2026-12-15-ui-ux-ssot.md)（角色、權限、深淺邊界＝唯一權威）
> 2. **本文件**（R1 視覺與樣式細節）
> 3. [2026-12-14-ui-ia-overhaul.md](./2026-12-14-ui-ia-overhaul.md)（v5 平板優先架構）
> 4. [comclass-ux-prototype.html](./comclass-ux-prototype.html)（可點擊原型，視覺參考；**其硬編碼色碼與 `<520px` 容器查詢不直接沿用**，見 §1.5、§2.5）
> 5. [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)（使用者可見文案唯一真相檔）
> **對齊依據**：`docs/roadmap.md` 第 6 節、`docs/superpowers/plans/2026-12-10-comclass-m6-m10-revised-v2.md` 第 8 節。
> **分支**：`design/m7.8-r1`（worktree `/Users/kaecer/workspace-2/.comclass-m7.8-design`）｜**日期**：2026-12-15

---

## 0. 給實作者的十條硬規則

1. **全站淺色**：R1 的九個頁面全部淺色（Light Studio）。**只有「線上教室」是深色，而線上教室屬 R2**。R1 不得新增任何深色 token，也不得把既有 `data-theme='projector'`、`data-theme='field'` 兩個深色主題改動或移除（見 §1.4）。
2. **色碼只准出現在 `packages/design-tokens`**：元件與頁面一律用 token 對應的 Tailwind 工具類；ESLint `comclass/no-hardcoded-color` 會擋 `#hex`／`rgb()`／`hsl()`，陰影、漸層、插畫填色同樣要走 token（§1.2、§4.5）。
3. **熱區 >= 48px**：任何可點、可輸入、可切換的元素，最小 `48px × 48px`（`min-h-12 min-w-12`）。原型裡出現的 `36px`／`38px`／`40px`／`42px` 按鈕**一律不沿用**。
4. **去文字化，但無障礙語意完整保留**：可見文案只留「圖示＋2–4 字動詞」；完整說明寫進 `aria-label`／`aria-describedby`／`.sr-only`。不得在按鈕或卡片內加括號註釋或兩行說明。
5. **每個畫面只有一個視覺主角**：主行動（primary）每畫面最多一個；其餘用 secondary／outline／ghost。
6. **角色裁切是「不渲染」，不是「disable」**：學生看不到的控制項，DOM 裡不得存在（不得用 `disabled` 或灰階代替）。不得出現「已隱藏教師控制項」之類的提示。
7. **五載具零溢位**：`390 / 680 / 820 / 1180 / 1440` 五個寬度，每一頁都要 `scrollWidth <= clientWidth`（§2.6、§7.1）。
8. **既有功能與路由不得退化**：20 個既有角色頁、全部既有路由、`/join` 的單一「課堂代碼」輸入框、以及 §7.6 列出的 E2E 錨點字串都要維持（§2.8、§7.6）。
9. **沒有資料就顯示空狀態，不放假資料**：後端未就緒的區塊（交流社群、今日課表、學校行事曆、AI 推薦、公開課櫥窗）一律渲染空狀態；測試用 fixture 只出現在測試檔。
10. **動效只用 `SPRING_DEFAULT`**（`{ type: 'spring', stiffness: 120, damping: 20 }`），支援 `prefers-reduced-motion`；禁止 linear 緩動（紅線 3）。

### 0.1 用語（使用者可見字串一律查 [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)）

| 概念 | R1 用語 | 禁止 |
| --- | --- | --- |
| 教室裡的螢幕 | 教室大螢幕／投影畫面 | 大屏、電視牆 |
| 教師授課畫面 | 授課畫面 | 中控台、主控台 |
| 教案複製 | 複製並改編教案 | 衍生、Fork |
| 三種 6 碼 | 班級加入碼／課堂代碼／投影配對碼 | 混用 |
| 旁聽 | 旁聽碼（僅受限線上即時課） | 旁聽代碼與課堂代碼混用 |
| 課堂狀態 | 尚未開課／課前預習／上課中／已暫停／已下課 | 自行另寫一份對照 |

---

## 1. R1 視覺系統 token

### 1.1 既有 token（維持不動）

`packages/design-tokens/src/tokens.css` 現有的 `--surface-*`、`--border-subtle`、`--text-*`、`--on-accent`、`--accent-*`、`--touch-target-min`、`--glass-blur`、`--projector-*` 全部維持現值。R1 **不修改**任何既有 token 的值，避免波及既有 20 個頁面。

### 1.2 需要新增的 token（全部加在 `packages/design-tokens/src/tokens.css` 的 `:root`）

Tailwind 端要同步加到 `apps/web/src/styles/app.css` 的 `@theme inline` 區塊（色碼用 `var()` 轉接，**不要**在 `app.css` 寫色值）。對應規則：`--color-x` → `bg-x`／`text-x`／`border-x`／`fill-x`／`stroke-x`；`--shadow-x` → `shadow-x`；`--radius-x` → `rounded-x`；`--text-x` → `text-x`；`--spacing-x` → `w-x`／`h-x`／`max-w-x`／`p-x`。

#### 1.2.1 角色識別（4 組 × 3）

| Token | 值 | Tailwind 主題鍵 | 用途 |
| --- | --- | --- | --- |
| `--role-teacher` | `#0f766e` | `--color-role-teacher` | 教師：填色、2px 框線、頭像底色 |
| `--role-teacher-soft` | `rgba(15, 118, 110, 0.10)` | `--color-role-teacher-soft` | 教師：淡底（選中態、徽章底、圖示底框） |
| `--role-teacher-strong` | `#0f766e` | `--color-role-teacher-strong` | 教師：淡底上的文字色（AA 已驗，§1.3） |
| `--role-student` | `#0369a1` | `--color-role-student` | 學生：填色、框線、頭像底色 |
| `--role-student-soft` | `rgba(3, 105, 161, 0.10)` | `--color-role-student-soft` | 學生：淡底 |
| `--role-student-strong` | `#0369a1` | `--color-role-student-strong` | 學生：淡底上的文字色 |
| `--role-school` | `#334155` | `--color-role-school` | 學校行政：填色、框線、頭像底色 |
| `--role-school-soft` | `rgba(51, 65, 85, 0.10)` | `--color-role-school-soft` | 學校行政：淡底 |
| `--role-school-strong` | `#334155` | `--color-role-school-strong` | 學校行政：淡底上的文字色 |
| `--role-parent` | `#b45309` | `--color-role-parent` | 家長：填色、框線、頭像底色 |
| `--role-parent-soft` | `rgba(180, 83, 9, 0.12)` | `--color-role-parent-soft` | 家長：淡底 |
| `--role-parent-strong` | `#92400e` | `--color-role-parent-strong` | 家長：淡底上的文字色（**與 base 不同色**，因 base 在淡底上只有 4.25:1） |

> **用法鐵律**：**填色與框線用 base，淡底上的文字用 strong**。`--role-parent` 與 `--accent-lock` 值相同（SSOT 拍板），但**不得**寫成 `var(--accent-lock)` 別名——兩者語意不同，未來可能分開調色。

#### 1.2.2 光暈、陰影、漸層

| Token | 值 | Tailwind 主題鍵 | 用途 |
| --- | --- | --- | --- |
| `--shadow-card` | `0 2px 8px rgba(16, 35, 49, 0.06)` | `--shadow-card` | 一般卡片 |
| `--shadow-raised` | `0 10px 28px rgba(16, 35, 49, 0.10)` | `--shadow-raised` | 浮起元素（預覽卡、彈窗內容） |
| `--shadow-overlay` | `0 20px 48px rgba(16, 35, 49, 0.18)` | `--shadow-overlay` | 彈窗、底部滑出卡 |
| `--shadow-glow-teacher` | `0 12px 30px rgba(15, 118, 110, 0.18)` | `--shadow-glow-teacher` | 【立即開課】當前身分光暈 |
| `--shadow-glow-student` | `0 12px 30px rgba(3, 105, 161, 0.18)` | `--shadow-glow-student` | 【進入課堂】當前身分光暈 |
| `--gradient-glow-teacher` | `linear-gradient(145deg, #ffffff 0%, #effaf8 100%)` | （無；見下方元件類別） | 光暈卡底 |
| `--gradient-glow-student` | `linear-gradient(145deg, #ffffff 0%, #eef7fc 100%)` | （無；見下方元件類別） | 光暈卡底 |
| `--gradient-cover-shade` | `linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(16, 35, 49, 0.30) 100%)` | （無；見下方元件類別） | 封面帶上疊的明暗層 |

Tailwind v4 沒有 `--background-image-*` 主題命名空間，漸層一律用 `app.css` 內的**元件類別**（只引用 token，不含色碼）：

```css
/* apps/web/src/styles/app.css — 只引用 var()，不得出現色碼 */
.glow-card-teacher { background-image: var(--gradient-glow-teacher); box-shadow: var(--shadow-glow-teacher); }
.glow-card-student { background-image: var(--gradient-glow-student); box-shadow: var(--shadow-glow-student); }
.cover-band-shade { background-image: var(--gradient-cover-shade); }
```

#### 1.2.3 表面、框線、遮罩

| Token | 值 | Tailwind 主題鍵 | 用途 |
| --- | --- | --- | --- |
| `--surface-glass-strong` | `rgba(255, 255, 255, 0.88)` | `--color-surface-glass-strong` | 固定 Top Bar、底部 Tab Bar（既有 `--surface-glass` 0.72 透明度不足，捲動時文字會被內容干擾） |
| `--border-control` | `#6b8296` | `--color-border-control` | **表單控制項邊框**（輸入框、選單、6 碼格、勾選框）。既有 `--border-subtle` 對白底只有 1.50:1，不符 WCAG 1.4.11 的 3:1 |
| `--overlay-scrim` | `rgba(16, 35, 49, 0.62)` | `--color-overlay-scrim` | 彈窗／滑出卡背後的遮罩 |

#### 1.2.4 語意色淡底（狀態膠囊用）

| Token | 值 | Tailwind 主題鍵 |
| --- | --- | --- |
| `--accent-live-soft` | `rgba(21, 128, 61, 0.12)` | `--color-accent-live-soft` |
| `--accent-lock-soft` | `rgba(180, 83, 9, 0.13)` | `--color-accent-lock-soft` |
| `--accent-warn-soft` | `rgba(185, 28, 28, 0.12)` | `--color-accent-warn-soft` |

> **狀態膠囊規則**：狀態（課堂狀態、公開直入、需旁聽碼）一律「**淡底 + `--text-primary` 文字 + 8px 色點**」，**不要**用彩色字配淡底（`--accent-live` 在自己淡底上只有 4.27:1、`--accent-lock` 只有 4.25:1，都不過 AA）。色點顏色用對應的 `--accent-*` base。顏色不是唯一線索：色點＋文字同時存在。

#### 1.2.5 圓角

| Token | 值 | Tailwind 主題鍵 | 用途 |
| --- | --- | --- | --- |
| `--radius-card` | `20px` | `--radius-card` | 一般卡片 |
| `--radius-hero` | `22px` | `--radius-hero` | 對稱主入口卡、彈窗、底部滑出卡 |
| `--radius-tile` | `18px` | `--radius-tile` | 次要入口磚、清單列 |
| `--radius-control` | `14px` | `--radius-control` | 按鈕、輸入框、選單 |
| `--radius-code-cell` | `12px` | `--radius-code-cell` | 6 碼輸入格 |

膠囊與圓形直接用 Tailwind 的 `rounded-full`。既有頁面的 `rounded-xl`／`rounded-2xl`／`rounded-3xl` 不強制改寫；**R1 新增或改寫的元件**一律用上表 token。

#### 1.2.6 字級（最小 12px；按鈕與輸入框固定 16px）

| Token | 值 | 行高 | 用途 |
| --- | --- | --- | --- |
| `--text-display` | `2rem`（32px） | `1.25` | 登入前首頁主標（`md:` 以上） |
| `--text-display-sm` | `1.75rem`（28px） | `1.25` | 登入前首頁主標（base） |
| `--text-h1` | `1.5rem`（24px） | `1.3` | 頁面標題 |
| `--text-h2` | `1.25rem`（20px） | `1.35` | 區塊標題、對稱卡標題 |
| `--text-title` | `1rem`（16px） | `1.4` | 卡片標題、清單列標題、按鈕 |
| `--text-body` | `0.875rem`（14px） | `1.5` | 內文 |
| `--text-meta` | `0.75rem`（12px） | `1.4` | 次要資訊、徽章、圖示標籤（全站最小字級） |
| `--text-num` | `1.875rem`（30px） | `1.05` | 數據塊數字（加 `tabular-nums`） |

Tailwind 對應：`--text-display`、`--text-display--line-height`、`--text-h1`、`--text-h1--line-height`……以此類推。**禁止** `text-[13px]` 這類任意字級；需要新字級先加 token。輸入框字級必須 >= 16px（iOS Safari 聚焦時會自動放大）。

#### 1.2.7 版面常數

| Token | 值 | Tailwind 主題鍵 | 用途 |
| --- | --- | --- | --- |
| `--topbar-height` | `64px` | `--spacing-topbar` → `h-topbar` | 固定 Top Bar 高度（所有載具一致） |
| `--rail-width` | `72px` | `--spacing-rail` → `w-rail` | 桌面／平板 Icon Rail |
| `--tabbar-height` | `66px` | `--spacing-tabbar` → `h-tabbar` | 手機底部 Tab Bar |
| `--content-max` | `1280px` | `--spacing-content` → `max-w-content` | 登入後主內容最大寬度 |
| `--landing-max` | `1120px` | `--spacing-landing` → `max-w-landing` | 登入前首頁容器最大寬度 |

若 `--spacing-*` 具名鍵在實作時無法產生工具類，退回 `w-[var(--rail-width)]` 這種寫法（尺寸不是色碼，不觸紅線）。

### 1.3 對比驗算（WCAG 2.1 AA，數值為實算）

| 前景 / 背景 | 對比 | 判定 |
| --- | --- | --- |
| `--text-primary` / `--surface-elevated` | 16.07:1 | 通過 |
| `--text-secondary` / `--surface-elevated` | 6.37:1 | 通過 |
| `--text-secondary` / `--surface-panel` | 5.38:1 | 通過 |
| `--on-accent` / `--role-teacher` | 5.47:1 | 通過 |
| `--on-accent` / `--role-student` | 5.93:1 | 通過 |
| `--on-accent` / `--role-school` | 10.35:1 | 通過 |
| `--on-accent` / `--role-parent` | 5.02:1 | 通過 |
| `--role-teacher-strong` / `--role-teacher-soft` | 4.75:1 | 通過 |
| `--role-student-strong` / `--role-student-soft` | 5.13:1 | 通過 |
| `--role-school-strong` / `--role-school-soft` | 8.76:1 | 通過 |
| `--role-parent-strong` / `--role-parent-soft` | 6.00:1 | 通過 |
| `--role-parent`（base）/ `--role-parent-soft` | 4.25:1 | **不通過** → 家長淡底文字必須用 strong |
| `--text-primary` / `--accent-live-soft` | 13.69:1 | 通過 |
| `--text-primary` / `--accent-lock-soft` | 13.47:1 | 通過 |
| `--text-primary` / `--accent-warn-soft` | 13.14:1 | 通過 |
| `--border-control` / `--surface-elevated` | 3.99:1 | 通過（非文字 3:1） |
| `--border-control` / `--surface-canvas` | 3.71:1 | 通過（非文字 3:1） |
| `--border-subtle` / `--surface-elevated` | 1.50:1 | **不通過** → 只能當裝飾性分隔線，不得當控制項邊框 |
| `--accent-primary` 當焦點環 / `--surface-elevated` | 5.47:1 | 通過 |
| 原型焦點色 `#2dd4bf` / 白底 | 1.86:1 | **不通過** → R1 焦點環改用 `--accent-primary` |

### 1.4 深淺邊界與既有深色主題

- R1 的九個頁面（§5）全部淺色，背景 `--surface-canvas`、卡片 `--surface-elevated`。
- **R1 不新增任何深色 token**。原型裡的 `--meet-*`（線上教室深色）屬 R2，R1 不得先加進 `tokens.css`，以免被誤用在淺色頁。
- 既有 `data-theme='projector'`（投影畫面）與 `data-theme='field'`（外景採集）兩個深色主題**維持原樣**，它們不在 R1 的九頁範圍內；驗收時不得把這兩頁的深色算成「深淺混雜」。
- **新增的角色色 token 只適用於淺色頁**。投影畫面與外景頁不得使用角色色（該兩頁未覆寫角色 token，對比會不足）。

### 1.5 禁止事項（視覺）

1. 元件、頁面、插畫、SVG 內不得出現 `#hex`／`rgb()`／`hsl()`；SVG 填色用 Tailwind 的 `fill-role-teacher` 這類工具類或 `currentColor`。
2. 不得為了「好看」新增 SSOT 以外的色相（紫、粉、靛、青等）。R1 的色相只有：青綠、深藍、石板灰、琥珀、現場綠、警告紅。
3. **不新增科目色票**：科目以「圖示＋文字」區分，封面帶用中性深色（`--text-primary`）加 `--gradient-cover-shade`（§5.1）。避免科目色與角色色互相誤認。
4. 不得用 `overflow-x: hidden` 掩蓋溢位；溢位要修版面（§2.6）。
5. 不得在卡片上使用 `backdrop-filter`（平板大量毛玻璃會掉幀）。毛玻璃只用於固定 Top Bar 與底部 Tab Bar。
6. 不得使用線性緩動、不得使用超過 1.5 秒的循環動畫（唯一的循環動畫是「上課中」色點的呼吸燈，reduced-motion 時停止）。

---
## 2. 全站外殼（App Shell）

### 2.1 結構

```
>= 768px（平板直向 / 平板橫向 / 桌機）
┌────────────────────────────────────────────────────────────────────┐
│ Top Bar 64px（sticky）  [聯 班聯網]            [頭像 姓名 身分徽章 ▾] │
├──────┬─────────────────────────────────────────────────────────────┤
│ Rail │  Main（max-w-content 1280px 置中，px-6）                      │
│ 72px │                                                             │
│ 首頁 │                                                             │
│ 交流 │                                                             │
│ 生態 │                                                             │
│ 專屬 │                                                             │
└──────┴─────────────────────────────────────────────────────────────┘

< 768px（手機 / 摺疊機）
┌──────────────────────────────┐
│ Top Bar 64px                 │
├──────────────────────────────┤
│ Main（px-4 / sm:px-5）        │
│                              │
├──────────────────────────────┤
│ Tab Bar 66px（4 格，fixed）   │
└──────────────────────────────┘
```

### 2.2 固定 Top Bar

- 高度 `--topbar-height`（64px，所有載具一致）；`sticky top-0 z-40`；底色 `bg-surface-glass-strong` + `backdrop-blur-[20px]` + `border-b border-border-subtle`。
- **左**：品牌＝38px 圓角方塊（`bg-accent-primary text-on-accent`，內嵌「聯」字）+「班聯網」18px 粗體。品牌是連結，連到當前身分的工作台首頁；`aria-label="班聯網首頁"`。
- **右（已登入）**：使用者膠囊按鈕，固定 ≥48px 高：
  - 頭像 32px 圓形（`bg-role-x text-on-accent`，取姓名首字）
  - 姓名（`--text-body` 粗體；<640px 以 `max-w-24 truncate` 截斷，完整姓名在 `aria-label` 與選單內）
  - 身分徽章（`bg-role-x-soft text-role-x-strong border-2 border-role-x`，12px 粗體）：教師／學生／學校行政／家長
  - 尾端 `▾`（L3 圖示）
  - 膠囊外框 `border-2 border-role-x`（色彩＋框線識別）
  - `aria-label="個人帳號管理與身分切換（目前身分：教師 林佩珊）"`、`aria-haspopup="menu"`、`aria-expanded`
- **右（未登入，僅登入前首頁）**：只有一個按鈕「免費註冊 / 登入」（primary，≥48px）。**不得**放旁聽碼輸入、不得放「匿名進班」。
- 行政／家長頁的「切換選單」按鈕（既有 `md:hidden` 的選單鈕）在 R1 併入 Top Bar 左側品牌旁，≥48px，`aria-label="切換選單"`、`aria-expanded`。
- Top Bar 內容寬度：`max-w-content` 置中；<768px 時左右內距 16px。

### 2.3 帳號選單（點膠囊開啟）

- `md:` 以上：320px 寬 popover，置於膠囊下方右對齊，`rounded-hero`、`shadow-overlay`、`bg-surface-elevated`。
- <768px：底部滑出卡（bottom sheet），`max-h-[80dvh]`，上方 4px 拖曳指示條（純視覺）。
- 內容（每列 ≥48px）：
  1. 目前身分摘要（非按鈕）：頭像、姓名、電子郵件、機構名稱、身分徽章。
  2. 身分切換（**僅多身分者渲染**）：`org_admin`／`super_admin` 在教師工作台時顯示「切換至校務治理」；在校務治理時顯示「切換至教師工作台」（沿用既有 `/teacher` 連結）。
  3. 登出（文字用 `--accent-warn`，不填色；`aria-label="登出"`）。
- 行為：Esc 關閉、點擊外部關閉、選取後關閉；焦點回到膠囊；焦點鎖在選單內（Tab 循環）。

### 2.4 Icon Rail（`md:` 以上，教師／學生）

- 寬 `--rail-width`（72px），`sticky top-topbar h-[calc(100dvh-64px)]`，`bg-surface-elevated`、`border-r border-border-subtle`、內距 `py-3 px-1.5`。
- 4 個項目，每項 64px 寬、≥58px 高，`rounded-tile`，L2 圖示 24px + 12px 標籤（`--text-meta`）。
- 選中態：`bg-role-x-soft text-role-x-strong` + 左側 3px 角色色指示條（形狀線索，不只靠顏色）+ `aria-current="page"`。
- 未選中：`text-text-secondary`，hover `bg-surface-panel`。
- 行政／家長 R1 **沿用既有 256px 側邊欄**（6 項／2 項），只換 Top Bar 與 token；壓成 4 格會遺失功能，留 R3 處理。

### 2.5 底部 Tab Bar（<768px，教師／學生）

- `fixed bottom-0 inset-x-0`，高 `--tabbar-height`（66px）加 `env(safe-area-inset-bottom)`；`bg-surface-glass-strong` + `backdrop-blur-[20px]` + `border-t border-border-subtle`。
- 4 等分格，每格 ≥48×48；L2 圖示 24px + 短標（2 字，`--text-meta`）。
- 選中態：`text-role-x-strong` + 圖示外加 `bg-role-x-soft` 圓角底 + `aria-current="page"`。
- Main 必須留 `pb-[calc(66px+env(safe-area-inset-bottom)+16px)]`，避免內容被蓋住。
- **決策**：底部 Tab Bar 的啟用門檻是 `<768px`（含 390 手機與 680 摺疊機），不是原型的 `<520px`。理由：680px 扣掉 72px Rail 只剩 608px，雙欄 Bento 會太擠；IA v5 對摺疊機本來就允許「底部精簡 Tab Bar」。此設計滿足「手機 ≤520px 底部 4 格」的要求。若業主要嚴格 520px 門檻，再於 `@theme` 加 `--breakpoint-phone: 520px`。

### 2.6 五載具斷點與寬度策略

使用 Tailwind v4 預設斷點（`sm 640`／`md 768`／`lg 1024`／`xl 1280`），以 **viewport media query** 判斷（不用容器的 container query；R2 教室舞台才需要 container query）。

| 載具 | 驗收寬度 | Tailwind 變體 | 導覽 | 對稱雙卡 | 次要入口 3 磚 | 課表牆 / 行事曆 | 內容寬度 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 手機 | 390 | base（<640） | 底部 Tab Bar | 1 欄 | 3 欄（每欄約 111px） | 單欄堆疊 | 100% − 32px |
| 摺疊機 | 680 | `sm:`（640–767） | 底部 Tab Bar | 2 欄，`gap-6`（24px 避摺痕） | 3 欄 | 單欄堆疊 | 100% − 40px |
| 平板直向 | 820 | `md:`（768–1023） | 72px Rail | 2 欄 | 3 欄 | 單欄堆疊 | 100% − 72 − 48 |
| 平板橫向 | 1180 | `lg:`（1024–1279） | 72px Rail | 2 欄 | 3 欄 | 65% / 35% | 同上 |
| 桌機 | 1440 | `xl:`（≥1280） | 72px Rail | 2 欄 | 3 欄 | 65% / 35% | 1280px 置中 |

**零溢位規則**（每頁必做）：
1. 所有 flex／grid 子項加 `min-w-0`。
2. 文字容器用 `break-words`；長字串（教案標題、姓名、機構名）用 `truncate` 或 `line-clamp-2`。
3. 禁止固定寬度（`w-[360px]` 這類）；改用 `w-full max-w-*`。
4. 6 碼輸入用 `grid-cols-6 gap-2`，每格 `min-w-0`。
5. 圖示與插畫用 `shrink-0`。
6. 驗收用 `document.documentElement.scrollWidth <= clientWidth`，不得靠 `overflow-x: hidden` 過關。

### 2.7 導覽項目（單一資料表，四處共用）

| key | 長標（Rail、aria-label） | 短標（Tab Bar） | 教師路由 | 學生路由 | L2 圖示（lucide-react） |
| --- | --- | --- | --- | --- | --- |
| `home` | 首頁 | 首頁 | `/teacher` | `/student` | `House`（備援 `Home`） |
| `comm` | 進班交流 | 交流 | `/teacher/community` | `/student/community` | `MessagesSquare`（備援 `MessageCircle`） |
| `eco` | 內容生態 | 生態 | `/teacher/lessons` | `/student/content` | `Library`（備援 `BookOpen`） |
| `space` | 班級管理／我的學習 | 班級／我的 | `/teacher/courses` | `/student/review` | `Users`／`GraduationCap` |

> 圖示名稱以專案已安裝的 `lucide-react@1.91` 匯出為準；實作時先確認名稱存在，不存在就用備援。圖示一律 `aria-hidden="true" focusable="false"`（沿用既有 `AppIcon`）。

### 2.8 路由 ↔ 空間 ↔ 次導覽晶片（既有路由全部保留）

| 空間 | 晶片（次導覽） | 路由 | R1 狀態 |
| --- | --- | --- | --- |
| 內容生態（教師） | 我的教案管理 | `/teacher/lessons` | 既有頁面重新排版 |
| | 分享與授權 | `/teacher/lessons?tab=share` | 新增分頁（唯讀清單＋前往編輯器） |
| | 教案市集 | `/teacher/lessons?tab=market` | 既有「公開教案庫」搬入 |
| | 影響力證明 | `/teacher/impact` | 既有頁面 |
| 班級管理（教師） | 我的班級 | `/teacher/courses` | 既有頁面 |
| | 課堂管理 | `/teacher/sessions` | 既有頁面 |
| | 班級學生 | `/teacher/students` | 既有頁面 |
| 內容生態（學生） | （無晶片） | `/student/content` | 新增頁面（唯讀） |
| 我的學習（學生） | 待辦與補課 | `/student/review` | 既有頁面 |
| | 課前預習 | `/student/pre-class` | 既有頁面 |
| | 歷史紀錄與錄影 | `/student/history` | 新增（資料：`/api/v1/me/makeup` 與錄影清單） |
| | 未來行事曆 | `/student/calendar` | 新增（課表＋校務活動） |
| | 學習檔案 | `/student/portfolio` | 既有頁面 |
| | 我的班級 | `/student/courses` | 既有頁面 |

- **既有 20 個角色頁與全部既有路由不得刪除或改路徑**；`/join`、`/sessions/:id/*`、`/projector`、`/field/:id`、`/remote/join`、`/verify/impact/:id` 維持原樣。
- 新增路由只有 5 個：`/teacher/community`、`/student/community`、`/student/content`、`/student/history`、`/student/calendar`；另加 `/teacher/lessons` 的 `?tab=` 分頁參數。
- 晶片列（次導覽）：`role="navigation"` + `aria-label="班級管理次導覽"`；每顆 ≥48px 高、`rounded-full`、14px 粗體；**可換行（flex-wrap）不橫向捲動**（6 顆晶片在 390px 會排成 2–3 行，不得隱藏項目）；選中態 `bg-role-x-soft text-role-x-strong border-2 border-role-x` + `aria-current="page"`。

---

## 3. 共用元件規格

### 3.1 卡片與容器

| 元件 | 規格 |
| --- | --- |
| `Card`（新元件） | `bg-surface-elevated border border-border-subtle rounded-card shadow-card p-4 md:p-5 min-w-0`。**R1 新頁面一律用 `Card`，不要重用既有 `GlassPanel`**（它的 `shadow-lg`／`rounded-3xl`／`backdrop-blur` 與 R1 規格不同，且大量毛玻璃在平板會掉幀）。既有頁面維持 `GlassPanel` 不動。 |
| `HeroCard`（對稱主入口） | 白底 `bg-surface-elevated`、`border-2 border-role-x`、`rounded-hero`、`p-5`、`min-h-[120px]`；左側角色插畫 64px（`shrink-0`），右側標題列（`--text-h2` 粗體，`text-role-x-strong`）＋角標膠囊＋一行副標（`--text-body text-text-secondary`，最多 2 行）。整張卡是按鈕。 |
| 光暈變體 | 加上 `.glow-card-teacher`／`.glow-card-student`（§1.2.2）。**只有當前身分那一張有光暈**，另一張維持白底。 |
| `Tile`（次要入口） | 垂直排列：`rounded-tile border border-border-subtle bg-surface-elevated p-3 min-h-24`；上方 L1 圖示 56px、中間標題 14px 粗體、下方一行 12px 副標。整塊可點，≥48px。 |
| `Row`（清單列） | `min-h-16 px-4 py-3 rounded-tile`，標題 16px 粗體＋meta 12–14px；右側放狀態膠囊或動作按鈕。整列可點時，整列都是熱區。 |
| `Stat`（數據塊） | 數字 `--text-num` + `tabular-nums`，標籤 `--text-body`。 |
| 區塊標題列 | `flex flex-wrap items-center justify-between gap-2`；標題 `--text-h2`；右側可放膠囊或次要按鈕。 |

### 3.2 按鈕

| 變體 | 規格 | 用途 |
| --- | --- | --- |
| primary（角色） | `bg-role-x text-on-accent`，`min-h-12 px-5 rounded-control text-title font-semibold` | 每畫面最多一個 |
| secondary | `bg-surface-panel text-text-primary` | 次要行動 |
| outline | `border border-border-control text-text-primary bg-transparent` | 第三順位、取消 |
| ghost | 文字＋hover `bg-surface-panel` | 表格列內、卡片角落 |
| icon-only | 48×48 正方形，`rounded-control`，**必填 `aria-label`** | 附件、關閉、複製 |
| danger | `bg-accent-warn text-on-accent` | 僅限破壞性動作（登出用文字色，不填色） |
| 尺寸 | 預設 48px；主行動 `min-h-14`（56px）。**禁止 <48px** | — |

- 狀態：disabled → `opacity-50 cursor-not-allowed` + `aria-disabled="true"`；loading → 文案換成「處理中…」+ `aria-busy="true"`，**寬度不得變動**（避免版面跳動）。
- 焦點：`focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary`（**不用**原型的 `#2dd4bf`）。
- 禁用 `title` 屬性當唯一說明來源。

### 3.3 膠囊、徽章、計數

- 角色徽章：`bg-role-x-soft text-role-x-strong border-2 border-role-x rounded-full px-2.5 py-1 text-meta font-bold`。
- 狀態膠囊：`bg-accent-*-soft text-text-primary` + 8px 色點 + 文字（§1.2.4）。
- 中性膠囊：`bg-surface-panel text-text-secondary`。
- 未讀數：`bg-accent-warn text-on-accent rounded-full min-w-6 h-6 px-1.5 text-meta font-bold` + `aria-label="3 則未讀"`。
- 課堂狀態文字一律取 `apps/web/src/lib/status-labels.ts` 的 `SESSION_STATUS_LABELS`，不得另寫一份。

### 3.4 輸入框與 6 碼輸入

- 輸入框：`min-h-12 rounded-control border border-border-control bg-surface-canvas px-3 text-title`；標籤在上（14px 粗體）；錯誤訊息在下（12px + `--accent-warn` + 圖示），並設 `aria-invalid="true"` 與 `aria-describedby`。
- 6 碼旁聽碼：`grid grid-cols-6 gap-2`，每格 `h-13 min-w-0 rounded-code-cell border-2 border-border-control bg-surface-canvas text-center text-[22px] font-bold`；`inputMode="text"`、`autoCapitalize="characters"`、第一格 `autoComplete="one-time-code"`；貼上自動分散、輸入自動跳格、退格回前一格；每格 `aria-label="旁聽碼第 N 碼"`；整組外加 `role="group" aria-label="旁聽碼"`。
- **`/join` 頁的「課堂代碼」維持既有單一輸入框**（E2E 用 `getByLabel('課堂代碼').fill()`），不得改成 6 格。

### 3.5 彈窗、底部滑出卡、Toast

- 彈窗：`role="dialog" aria-modal="true" aria-labelledby`；遮罩 `bg-overlay-scrim`；內容 `rounded-hero bg-surface-elevated shadow-overlay max-w-[520px] w-full p-5 max-h-[86dvh] overflow-y-auto`。<768px 改為底部滑出卡。
- 行為：開啟時鎖定背景捲動、焦點移入第一個可互動元素、Tab 循環、Esc 關閉、關閉後焦點回到觸發元素。
- Toast：沿用既有 `useToast`（`packages/ui`）。**主要資料的錯誤不得只靠 Toast**，要在頁面內顯示錯誤狀態（§3.6）。

### 3.6 空狀態、載入、錯誤（統一規格）

| 狀態 | 結構 | 文案規則 |
| --- | --- | --- |
| 空狀態 | `Card` 內：L1 中性圖示 56px（`bg-surface-panel` 底框 + `text-text-secondary` 圖示）＋ 標題 16px 粗體 ＋ 一行說明 14px ＋ 最多 2 個按鈕 | 說明「為什麼空」＋「下一步」，不得寫工程術語或里程碑代號 |
| 載入 | 3 列骨架（`bg-surface-panel` 圓角塊）+ `aria-busy="true"` + `.sr-only`「載入中」 | 骨架高度要接近真實內容，避免載入後跳動 |
| 錯誤 | `Card` 左側 4px `--accent-warn` 邊框 ＋ 圖示 ＋ 訊息 ＋「重試」按鈕（≥48px）；`role="alert"` | 訊息用 `getErrorMessage()` 的白話結果，不得直接顯示錯誤碼 |

### 3.7 鍵盤與焦點

1. 每頁第一個 Tab 目標是「跳至主要內容」連結（`.sr-only focus:not-sr-only`）。
2. 焦點順序依視覺順序；不得用 `tabindex > 0`。
3. 焦點環一律 3px `--accent-primary` + 2px 偏移，任何底色都要看得見。
4. 卡片整塊可點時，用 `<button>` 或 `<a>`（不得用 `<div onClick>`）。
5. 切換分頁用 `role="tablist"`／`role="tab"`／`role="tabpanel"`，支援左右方向鍵。
6. 膠囊與晶片選中態要有 `aria-current`；開關用 `role="switch"` + `aria-checked`。
7. 動態結果（載入完成、錯誤、已複製）用 `aria-live="polite"` 區域宣告。

### 3.8 動效

- 進場／退場：Framer Motion + `SPRING_DEFAULT`，只動 `opacity` 與 `translateY(8px)`。
- `prefers-reduced-motion` → 走既有 `springTransition(true)`（`duration: 0.01`）。
- 「上課中」色點呼吸燈：1.5 秒循環、只動 opacity；reduced-motion 時停止。
- 禁止 linear、禁止超過 300ms 的位移動畫、禁止捲動視差。

---

## 4. 三級圖示與角色具象插畫

### 4.1 三級規格

| 層級 | 尺寸 | 樣式 | 色彩 | 用途 |
| --- | --- | --- | --- | --- |
| **L1 核心** | 52–72px | Duotone 雙色：圓角底框（`rounded-tile`）+ 內嵌 28–32px 圖示；或角色插畫 | 底框 `bg-role-x-soft`／`bg-surface-panel`，圖示 `text-role-x`／`text-text-secondary` | 對稱主入口（64px 插畫）、次要入口磚（56px）、空狀態（56px） |
| **L2 導覽** | 24–32px | 圓角實心或雙色徽章 | 選中 `text-role-x-strong`；未選中 `text-text-secondary` | Icon Rail、Tab Bar、晶片、科目圖示、狀態圖示 |
| **L3 微操作** | 18–20px | 1.8px 等寬單線 | `text-text-secondary` | 下拉箭頭、複製、關閉、附件、傳送、計時 |

- 圖示來源：**只用 `lucide-react`（既有依賴，ISC 授權）**。不得引入新圖示套件、不得下載外部圖庫、不得使用 emoji 當圖示。
- 一律 `aria-hidden="true" focusable="false"`；可及名稱由按鈕文字或 `aria-label` 提供。
- 同一個概念全站同一個圖示（例：教案＝`BookOpen`、課堂＝`PlayCircle`、班級＝`Users`）。

### 4.2 四張角色具象插畫

- 位置：`apps/web/src/components/illustrations/`（四張各一個具名匯出，共用一個 `RoleIllustration` 型別）。
- 格式：**內聯 SVG**，`viewBox="0 0 64 64"`，每張 ≤ 12 個路徑，純幾何構成（圓角矩形、圓形、直線），不使用點陣圖、不使用外部檔案。
- 色彩：**雙色**，只用 `fill-role-x`（主體）＋ `fill-role-x-soft`（背景塊）＋ `fill-surface-elevated`（留白）；不得出現色碼。線條用 `stroke-role-x`。
- 尺寸：由外層 `className` 控制（`w-16 h-16` = 64px）；`aria-hidden="true" focusable="false"`。
- 造型（皆為正面、幾何、無臉部細節）：

| 插畫 | 構圖 | 用在哪 |
| --- | --- | --- |
| 教師講台 | 下三分之一為梯形講台；中間為圓頭＋肩線人物；右上為簡報板（矩形＋兩條折線） | 【立即開課】卡、教師空狀態 |
| 學生舉手 | 下三分之一為桌面橫條；中間為圓頭人物；右上一隻舉起的手臂＋一個圓點（提問） | 【進入課堂】卡、學生空狀態 |
| 行政建築 | 對稱建築：三角形屋頂＋矩形主體＋三根柱＋旗桿 | 學校治理頁標題卡 |
| 家長親子 | 兩個高低不同的人物並排（大手牽小手）＋上方一個圓角愛心 | 家長端標題卡 |

- 插畫只出現在淺色頁；投影畫面與外景頁不得使用（§1.4）。

---
## 5. 逐頁 R1 視覺規格

> 每頁共通：淺色；主行動最多一個；所有互動元素 ≥48px；每頁都要過 §2.6 的零溢位與 §3.7 的鍵盤規則。以下「草圖」為 `>= 1024px` 的版面，較窄載具依 §2.6 收斂。

### 5.0 登入頁（`/login`，含 `?role=student|parent`）

- **定位**：R1 沿用既有表單與欄位，只換外觀（`Card`、token、字級、熱區），**不得改動欄位標籤與按鈕文字**（E2E 依賴，§7.6）。
- 版面：置中單欄 `max-w-[560px]`，`Card` 內距 `p-6`；標題 `--text-h1`；欄位依 §3.4；主按鈕「註冊並開始備課」／「登入」（primary，56px）；次要按鈕「已有帳號，改為登入」／「沒有帳號，建立教師帳號」（ghost）；機構帳號登入按鈕（secondary，全寬）。
- 學生入口的「使用 6 碼課堂代碼免登入」連結維持文字連結（≥48px 高）。
- 錯誤：欄位下方的行內錯誤（`aria-invalid` + `aria-describedby`）；送出失敗用 Toast「登入失敗」+ 行內摘要（`role="alert"`）。
- 背景 `bg-surface-canvas`，不放插畫（避免與推廣首頁重複）。

### 5.1 登入前公開推廣首頁（`/`，未登入）

**權限**：未登入訪客。已登入者由既有 `Navigate` 分流，不停留此頁。

```
Top Bar（guest）  [聯 班聯網 ComClass]                         [免費註冊 / 登入]
─────────────────────────────────────────────────────────────────────────────
容器 max-w-landing
┌───────────────────────────────────┬──────────────────────────────────┐
│ 膠囊：開源 AGPL-3.0・One World,     │ 介面優勢即時切換卡（2px 邊框隨分頁換色）│
│       One Classroom                │ [軟體廣播] [班班相聯] [內容生態]      │
│ h1 智慧互動教室與線上學習平台         │ ┌──────────────────────────────┐ │
│ 副標 2 行（--text-body）             │ │ 分頁標題（16px 粗體，分頁色）     │ │
│ [免登入 10 秒試玩一般教室] [免費註冊]  │ │ 1–2 行說明 + L2 圖示 32px      │ │
│                                   │ └──────────────────────────────┘ │
└───────────────────────────────────┴──────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────────┐
│ 角色入口 4 磚：教師／學校登入｜學生進班｜家長登入｜匿名進班（免登入）           │
└──────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────────────────┐
│ 公開即時教學與教案生態精選        [旁聽僅限線上即時教學（選課後才依條件輸入旁聽碼）]│
│ 3 欄課程卡（封面帶＋標題＋授課教師＋按鈕）                                   │
└──────────────────────────────────────────────────────────────────────────┘
頁尾：班聯網 ComClass・開源 AGPL-3.0（純文字，無連結）
```

- **h1 必須是「智慧互動教室與線上學習平台」**（用語表的首頁主標，且為 E2E 錨點）。原型的「把教學從封閉管理解放為…」改放副標第一行。
- 主標字級：base `--text-display-sm`（28px）、`md:` 以上 `--text-display`（32px）。
- **主行動**：「免登入 10 秒試玩一般教室」（primary 教師青綠，56px）；次要：「免費註冊 / 登入」（outline，56px）。
- **10 秒試玩（純前端預覽，不建立課堂）**：點擊後把焦點移到「介面優勢即時切換卡」，並依序切換三個分頁各約 3 秒（共約 10 秒）；使用者手動切換即停止；`prefers-reduced-motion` 時只移焦不自動切換。R1 **不渲染**「試用電子白板」按鈕（白板屬 R2）。
- **介面優勢三色切換**：軟體廣播＝`--role-teacher`、班班相聯＝`--role-student`、內容生態＝`--accent-live`。選中分頁按鈕填色＋白字，未選中 `bg-surface-panel`。卡片外框 2px 用選中色；預覽區 `min-h-[150px]` 避免高度跳動。分頁用 `role="tablist"`，支援左右方向鍵。
- **角色入口 4 磚**（整塊是連結，≥64px 高）：標題文字**必須完全等於**「教師／學校登入」「學生進班」「家長登入」「匿名進班（免登入）」；連結目標依序為 `/login?role=teacher`、`/login?role=student`、`/login?role=parent`、`/join`。第四磚副標寫「輸入 6 碼課堂代碼」（**不得**寫成旁聽碼）。
- **公開課櫥窗**：3 欄卡片（`lg:` 3 欄／`sm:` 2 欄／base 1 欄）。卡片：封面帶 68px（`bg-text-primary` + `.cover-band-shade` + 科目 L2 圖示 + 兩個膠囊）＋ 標題 16px 粗體 ＋ 授課教師 12px ＋ 按鈕（公開直入＝primary 學生藍「直接進入」；受限＝outline「申請旁聽」）。**頁面上不得有旁聽碼輸入框**；按「申請旁聽」才開 §3.4 的 6 碼彈窗。
- **資料未就緒時**（目前 `/lessons/public` 需登入且需教師身分，公開課堂 API 不存在，見 §9）：整段顯示空狀態卡——標題「精選內容即將推出」、說明「先免費註冊，建立你的第一份公開教案」、按鈕「免費註冊 / 登入」。**不得放假課程卡**。
- **效能**：首屏只用文字與內聯 SVG；櫥窗資料在首屏之下且不得阻塞 FCP；不新增字型檔（`/` 的冷啟動 FCP 必須 < 2000ms，E2E 有驗）。
- a11y：h1 為頁面唯一主標；四磚與按鈕的可及名稱含可見文字；預覽卡分頁有 `aria-selected`；櫥窗區塊 `aria-labelledby` 指向區塊標題。

### 5.2 登入後首頁（教師 `/teacher`、學生 `/student`）

**權限**：教師工作台（含 `org_admin` 兼教師）、學生。行政／家長的首頁見 §5.7、§5.8（沿用既有儀表板）。

```
Top Bar（已登入）
┌───────────────────────────────────┬──────────────────────────────────┐
│ 【立即開課】白底・青綠 2px 框         │ 【進入課堂】白底・深藍 2px 框         │
│ 教師講台插畫 64px  立即開課  [角標]   │ 學生舉手插畫 64px  進入課堂  [角標]   │
│ 一行副標                            │ 一行副標                            │
└───────────────────────────────────┴──────────────────────────────────┘
┌──────────────────┬──────────────────┬───────────────────────────────┐
│ 學習交流社群       │ 內容生態與備課市集  │ 班級管理／我的學習               │
│ L1 圖示 56px       │ L1 圖示 56px      │ L1 圖示 56px                   │
└──────────────────┴──────────────────┴───────────────────────────────┘
┌───────────────────────────────────────┬──────────────────────────────┐
│ 課表牆（tabs）                          │ 學校行事曆                     │
│ 今日課表｜AI 自適應推薦公開課｜常用教室    │ 近期校務活動（≤5 筆）           │
│ 分頁內容（2 欄清單列）                    │                              │
└───────────────────────────────────────┴──────────────────────────────┘
```

- 頁面頂端保留一行身分眉標（`--text-body text-text-secondary`）：教師工作台寫「教師工作台」、學生寫「學生工作台」（**E2E 錨點，文字需完全相同**）。
- **對稱雙卡**（§3.1 `HeroCard`）：兩張都是白底、圓角 22px、2px 角色框。**只有當前身分那張有光暈與角標**：
  - 教師視角：立即開課 → `.glow-card-teacher` + 角標「教師推薦」；進入課堂 → 無光暈 + 中性膠囊「選課旁聽」。
  - 學生視角：進入課堂 → `.glow-card-student` + 角標「今日課程」；立即開課 → 無光暈 + 中性膠囊「翻轉小老師」。
  - 角標放在標題列右側（**不絕對定位**，避免 390px 重疊）。
  - 副標（各一行）：立即開課＝教師「一般教室・線上教室・教課計畫」／學生「小組投影展示・同學線上討論」；進入課堂＝「已修課直接進班，受限公開課按需申請旁聽」。
- **【立即開課】點擊後**（彈窗，`role="dialog"`）：
  - 教師 3 個選項（每個 ≥64px 的 `Row`）：一般教室（軟體廣播＋LMS）／線上教室（多方視訊會議）／制定教課計畫・選教案。**R1 過渡行為**：前兩項都導向 `/teacher/sessions`（R2 才分家）；第三項導向 `/teacher/lessons`。`remote_video` 關閉時不渲染「線上教室」。
  - 學生 2 個選項：小組教室投影展示／發起同學線上討論室。**不得出現「制定教課計畫」**。後端不支援學生開課時（`POST /sessions` 需教師身分），顯示降級說明卡：「你的帳號目前無法開課，翻轉小老師功能即將推出」+ 按鈕「回到我的學習」（待業主確認，§10）。
- **【進入課堂】點擊後**：學生＝已修課／進行中課堂一鍵直入（沿用既有 `enterSession`，**零 6 碼攔截**）；教師＝導向課堂清單。頁面上不出現「輸入課堂代碼」為主要路徑。
- **次要入口 3 磚**（§3.1 `Tile`，3 欄）：學習交流社群／內容生態與備課市集（學生視角改為「公開學習資源探索」）／班級管理（學生為「我的學習」）。base 寬度用短標（交流社群／內容生態／班級管理／我的學習）。
- **課表牆**（`Card`，`lg:` 佔 65%）：
  - 分頁：今日課表｜AI 自適應推薦公開課｜常用教室（`role="tablist"`）。
  - 今日課表：資料 `GET /api/schedules/today`（§5.9）；每列＝時間（`--text-title` 粗體、`tabular-nums`）＋課程名稱＋教室＋狀態膠囊＋動作按鈕；整列 ≥64px。
  - AI 自適應推薦公開課：每卡含來源膠囊（「AI 依錯題本推薦」／「AI 推薦探究延伸課」）＋標題＋一行理由＋按鈕（公開直入＝「直接觀看」；受限＝「輸入旁聽碼」）。`ai_tutor` 關閉時整個分頁不渲染。資料未就緒 → 空狀態「目前沒有推薦課程」。
  - 常用教室：最近 4 堂課的捷徑（資料 `listSessions`，依 `startedAt` 由新到舊）；有 `room_label` 時顯示教室。
- **學校行事曆**（`lg:` 佔 35%，`md:` 以下堆疊於課表牆之下）：資料 `GET /api/public/calendar`（§5.9）；每列＝日期塊（月／日大數字）＋標題＋類別膠囊＋地點；≤5 筆。
- 狀態：每個分頁都要有骨架、空狀態、錯誤（§3.6）。空狀態文案：今日課表「今天沒有排課」＋按鈕「查看課堂管理」；行事曆「近期沒有校務活動」。
- 斷點：base 1 欄（雙卡堆疊、3 磚 3 欄、課表牆與行事曆堆疊）；`sm:` 雙卡 2 欄；`md:` 雙卡 2 欄；`lg:` 以上課表牆 65%／行事曆 35%。

### 5.3 學習交流社群（教師 `/teacher/community`、學生 `/student/community`）

**權限裁切（SSOT）**：教師＝群組討論＋傳檔＋通訊錄選員開會＋群組立即開課＋公告派發；學生＝只有群組討論、提問、傳檔。

```
┌────────────────────┬───────────────────────────────────────────────┐
│ 群組清單 280px       │ 對話標題列：群組名稱        [教師控制項（僅教師）]  │
│ [搜尋群組]           │ ──────────────────────────────────────────── │
│ 高一忠班・物理  (3)  │ 訊息泡泡（in：surface-panel／out：角色色）        │
│ 探究第 2 小組        │                                               │
│                    │ ──────────────────────────────────────────── │
│                    │ [附件] [輸入框（自動長高）................] [傳送]   │
└────────────────────┴───────────────────────────────────────────────┘
```

- **教師控制項**（對話標題列右側，各 ≥48px）：通訊錄選員開會（outline）、群組立即開課（primary 教師青綠）、公告派發（outline）。**學生視角不得渲染**，也不得顯示「已隱藏…」提示。
- 群組清單列：≥64px；群組頭像（首字，角色色底）＋名稱（16px 粗體）＋最後訊息預覽（12px，單行截斷）＋時間＋未讀數（`aria-label="N 則未讀"`）。選中列 `bg-role-x-soft` + 左側 3px 指示條。
- 訊息泡泡：in `bg-surface-panel text-text-primary`、out `bg-role-x text-on-accent`；圓角 16px（其中一角 4px）；最大寬度 base 82%／`md:` 68%；文字 `--text-body`；時間 `--text-meta`。附件以 ≥48px 的晶片呈現（檔名截斷＋下載圖示）。
- 輸入列：附件（icon-only，`aria-label="附加檔案"`）＋文字框（`min-h-12`，最多長高到 4 行）＋傳送（圖示＋「傳送」）。桌機 Enter 送出、Shift+Enter 換行；觸控裝置 Enter 換行、一律用送出的按鈕。
- **R1 實務**：後端尚無群組／訊息 API（見 §9），R1 交付「頁面骨架＋權限裁切＋空狀態」。無資料時整頁顯示空狀態：標題「還沒有交流群組」、說明「上完課後會自動建立該課的交流群組」、教師另加按鈕「前往課堂管理」。**不得放示範對話**。裁切邏輯以元件測試（fixture）驗證。
- 斷點：base 與 `sm:` 為單欄（先群組清單、選中後進入對話，返回鍵 `aria-label="返回群組清單"`）；`md:` 以上為 280px + 1fr 兩欄。

### 5.4 內容生態與備課市集

**教師**（`/teacher/lessons` ＋ `?tab=share|market`、`/teacher/impact`）

- 頁面標題「內容交換生態 × 108 課綱備課市集」+ 晶片列：我的教案管理｜分享與授權｜教案市集｜影響力證明。
- **我的教案管理**：既有教案清單改用 `Row`；每列＝標題＋科目・年級＋公開範圍膠囊＋授權膠囊＋動作（編輯／複製）。頁首按鈕「建立教案」（primary）與「舊檔轉教材」（secondary）。課綱檢索（`searchCurriculum`）維持既有區塊。
- **分享與授權**：唯讀清單（每列＝教案標題＋公開範圍＋授權條款＋「變更」連結，連到編輯器的既有欄位）。**R1 不做批次授權表單**。
  - 公開範圍文字：僅自己／機構內共享／公開（社群可衍生）。授權文字：`CC BY`／`CC BY-SA`／`CC BY-NC-SA`／`保留所有權利`。**這兩組文字必須抽到單一檔案**（現有 `LessonEditorPage` 與 `TeacherLessonsPage` 各有一份 `LICENSE_LABELS`，R1 合併為 `apps/web/src/lib/license-labels.ts`，比照 `status-labels.ts`）。
- **教案市集**：既有「公開教案庫」搬入：關鍵詞搜尋（`aria-label="公開教案關鍵詞"`）＋結果卡（封面帶＋標題＋科目・年級＋授權膠囊＋「預覽」與「複製並改編教案」）。`all_rights_reserved` 的教案，「複製並改編教案」按鈕不渲染（不是 disabled）。
- **影響力證明**：沿用既有頁面內容，換 `Card` 與 token。

**學生**（`/student/content`）

- 頁面標題「公開學習資源探索」+ 身分膠囊「學生唯讀探索」。
- 3 欄資源卡（封面帶＋標題＋科目・年級＋授權膠囊＋「開啟學習包」）。**不得出現**教案編輯、授權設定、複製改編、建立教案等任何教師控制項。
- 資料：需要學生可讀的公開教案端點（現行 `/lessons/public` 需教師身分，見 §9）。取不到時顯示空狀態「目前沒有可瀏覽的公開學習資源」。

**訪客**：不提供獨立頁面；未登入者由推廣首頁的櫥窗（§5.1）接觸公開內容，複製／匯入需先登入。

### 5.5 班級管理（教師 `/teacher/courses`、`/teacher/sessions`、`/teacher/students`）

- 頁面標題卡：左側 6px `--role-teacher` 邊框、角色膠囊「教師專屬空間」、標題「班級管理：{班級名稱}」、右側主行動「開啟一般教室」（primary）。
- 晶片列：我的班級｜課堂管理｜班級學生（§2.8）。
- **我的班級**：每班一張 `Row`（班級名稱＋科目・學期＋人數＋「班級加入碼」晶片＋動作）。「班級加入碼」需可一鍵複製（icon-only 按鈕，`aria-label="複製班級加入碼"`，複製後 `aria-live` 宣告「已複製」）。
- **課堂管理**：沿用既有課堂清單與「建立課堂」流程；每列含課堂狀態膠囊（`SESSION_STATUS_LABELS`）、課堂代碼、「進入教室」按鈕。
- **班級學生**：沿用既有內容，換 `Row` 與 token。
- 數據塊（`Stat`）最多 3 個：實體出席／遠距旁聽／歷程待審；數字用 `--text-num` + `tabular-nums`。
- **模組狀態（唯讀）**：頁面底部一張 `Card`，標題「已啟用的學習模組」，以膠囊列出開啟中的模組（§5.9）；**R1 不做開關**。

### 5.6 我的學習（學生 `/student/review`、`/student/pre-class`、`/student/history`、`/student/calendar`、`/student/portfolio`、`/student/courses`）

- 頁面標題卡：左側 6px `--role-student` 邊框、角色膠囊「學生專屬空間」、標題「我的學習」。
- 晶片列：待辦與補課｜課前預習｜歷史紀錄與錄影｜未來行事曆｜學習檔案｜我的班級（可換行，不橫捲）。
- **待辦與補課**：補課卡含環形進度（80px，環色 `--role-student`、底環 `--surface-panel`）＋「已看 X%」＋「達 Y% 即完成補課」＋播放控制（後退 10 秒／快轉 10 秒，≥48px）。用語依 §0.1（倍速、快轉 10 秒、後退 10 秒、已完成 X%、補課已完成）。`recording_makeup` 關閉時整個分頁不渲染。
- **歷史紀錄與錄影**：每列＝日期＋課堂標題＋「共 N 頁板書 PDF 與個人作答」＋「檢視板書」按鈕。`recording_makeup` 關閉時不渲染。
- **未來行事曆**：合併「未來課表」（`course_schedules`）與「校務活動」（`school_calendar_events`），依日期分組；每組標題為日期（`--text-title` 粗體）。空狀態「目前沒有未來的課或活動」。
- **學習檔案**：沿用既有 `/student/portfolio`。**R1 不以 `portfolio_draft` 隱藏既有功能**（避免功能退化）；M8A 的匯出包入口留 M8A。
- **未實作模組不渲染**：`self_assessment_errorlog`、`self_directed_plan`、`peer_review` 屬 M8.5，R1 **不得**渲染預告卡或「即將推出」空殼（避免假功能）。

### 5.7 學校治理（`/school/*`）

- R1 範圍：**只換 Top Bar（身分色標＝石板灰）與 token**，沿用既有 6 項側邊欄與既有頁面內容。
- 頁面標題卡：左側 6px `--role-school` 邊框、角色膠囊「學校行政治理」、標題「{機構名稱}」。
- 三個 `Stat`（班級數／近期課堂／機構人員）＋近期課堂清單（`Row`）。
- 學校行事曆卡（§5.9）可放在總覽頁；週課表視覺化與 `module_flags` 控制面板留 R3。
- 既有「影音與錄影政策」「AI 治理」等頁面內容不動，只換容器樣式。

### 5.8 家長端（`/parent`、`/parent/reports`）

- R1 範圍：只換 Top Bar（身分色標＝琥珀）與 token，沿用既有 2 項側邊欄。
- 版面：`max-w-[430px]` 置中單欄（手機優先）。
- 卡片：左側 6px `--role-parent` 邊框、角色膠囊「家長關懷端」、標題「{孩子姓名}・今日 N 堂課全勤」、一行白話摘要（`--text-body`）。
- 親子綁定表單：沿用既有欄位與按鈕（≥48px）；空狀態「尚無已核准之親子綁定，請聯繫學校管理員核准」。
- 家長端不得出現任何課堂控制項、不得進入教室（既有文案已說明，保留）。

### 5.9 今日課表、學校行事曆、模組開關可視元件

**TodayScheduleCard（今日課表）**
- 資料：`GET /api/schedules/today`（前端需求，非後端規格）：`{ items: [{ id, courseName, lessonTitle, startTime, endTime, periodNo, roomLabel, sessionId, status }] }`。
- 版面：每列 ≥64px；左＝節次與時間（`--text-title` 粗體、`tabular-nums`），中＝課程名稱＋教室，右＝狀態膠囊＋動作按鈕（「進入課堂」／「進入教室」／「預習」）。
- 狀態：骨架 3 列；空「今天沒有排課」；錯誤「無法載入今日課表」+「重試」。
- 寬度：base 單欄；`sm:` 以上時間欄固定 96px。

**SchoolCalendarCard（學校行事曆）**
- 資料：`GET /api/public/calendar`（未登入只看 `visibility=public`；已登入可看 `org`）。
- 版面：日期塊（月份 12px + 日期 `--text-num` 30px）＋標題 16px 粗體＋類別膠囊＋地點 12px；≤5 筆；每列 ≥64px。
- 狀態：骨架 3 列；空「近期沒有校務活動」；錯誤 + 重試。

**ModuleGate 與模組狀態**
- `ModuleGate`（包裝元件）：`flag` 關閉 → **不渲染子層**（DOM 不存在，不是 `hidden`、不是 `disabled`）。
- 旗標來源：`GET /api/v1/me/module-flags`（兩層繼承後的結果）。取不到時使用內建預設（§下表），**不得**預設全開。
- R1 只做 `ModuleGate` 與唯讀「模組狀態」卡；開關面板（`role="switch"`）留 R3。

| 旗標（API／DB） | 前端鍵名 | R1 關閉時隱藏的項目 | 預設（API 不可用時） |
| --- | --- | --- | --- |
| `remote_video` | `remoteVideo` | 開課選項「線上教室」、任何線上教室入口 | 開 |
| `recording_makeup` | `recordingMakeup` | 我的學習「待辦與補課」「歷史紀錄與錄影」分頁 | 開 |
| `ai_tutor` | `aiTutor` | 首頁「AI 自適應推薦公開課」分頁 | 開 |
| `field_capture` | `fieldCapture` | R1 頁面無對應項目（外景入口在教室端） | 開 |
| `portfolio_draft` | `portfolioDraft` | R1 不隱藏既有學習檔案（僅 M8A 匯出包會用到） | 關 |
| `parent_digest` | `parentDigest` | R1 不隱藏既有家長報告 | 關 |
| `self_assessment_errorlog`／`self_directed_plan`／`peer_review` | 同名（camelCase） | R1 未實作，本來就不渲染 | 關 |
| `hub_commerce` | `hubCommerce` | R1 未實作 | 關 |

- 旗標鍵名轉換集中在一個檔案（`apps/web/src/lib/module-flags.ts`），不得在元件內各自硬寫。

---
## 6. 給 `minimax-m3.1` 的實作清單

> 依序執行；每一階段完成定義（DoD）都要滿足才進下一階段。全程不動既有路由與既有頁面的功能邏輯。

### Phase 0：Token（`packages/design-tokens` + `apps/web/src/styles/app.css`）
1. 在 `tokens.css` 的 `:root` 新增 §1.2 的全部 token（角色 12 個、陰影 5 個、漸層 3 個、表面 3 個、語意淡底 3 個、圓角 5 個、字級 8 個含行高、版面常數 5 個）。
2. 在 `app.css` 的 `@theme inline` 補對應主題鍵（`--color-*`、`--shadow-*`、`--radius-*`、`--text-*`＋`--text-*--line-height`、`--spacing-*`）。
3. 在 `app.css` 加三個元件類別 `.glow-card-teacher`、`.glow-card-student`、`.cover-band-shade`（只引用 `var()`）。
4. **DoD**：`pnpm lint` 綠；`grep -rn "#[0-9a-fA-F]\{3,8\}\|rgb(\|hsl(" apps/web/src packages/ui/src` 在 R1 新增檔案中為零。

### Phase 1：外殼與共用元件
1. `Card`、`HeroCard`、`Tile`、`Row`、`Stat`、`Chip`、`Pill`、`EmptyState`、`Skeleton`、`ErrorState`、`CodeInput`（6 碼）、`Modal`／`BottomSheet`、`ModuleGate`、`RoleIllustration`（4 張）。
2. `AppShell`（Top Bar + Rail/Tab Bar + Main）與 `AccountMenu`；`useNavItems()` 依 §2.7 的單一資料表產生 Rail 與 Tab Bar。
3. `spaceForPath()` 依 §2.8 決定 Rail 選中項與晶片列。
4. **DoD**：五個寬度下外殼零溢位；登入／登出／身分切換可用；`aria-current` 正確。

### Phase 2：頁面
1. 登入前首頁（§5.1）→ 登入後首頁（§5.2）→ 交流社群（§5.3）→ 內容生態（§5.4）→ 班級管理／我的學習（§5.5、§5.6）→ 行政／家長（§5.7、§5.8）→ 今日課表／行事曆／模組（§5.9）。
2. 既有 20 個角色頁**只換外觀**（`GlassPanel` → `Card`、token、字級、熱區），不改資料流、不改路由、不改按鈕文字。
3. **DoD**：每頁五寬度零溢位；每頁有空／載入／錯誤三態；角色裁切符合 §7.2。

### Phase 3：無障礙與文案
1. 補齊所有 `aria-label`、`aria-describedby`、`.sr-only`、`.sr-only` 跳至內容連結、`aria-live` 宣告。
2. 逐字檢查可見文案是否符合 [ux-glossary-zh-tw.md](../ux-glossary-zh-tw.md)；新詞先補進用語表再進程式碼。
3. **DoD**：鍵盤可完成每頁主要任務（Tab／Shift+Tab／Enter／Space／Esc／方向鍵）；焦點環可見；`pnpm check:zh-hant` 綠。

### Phase 4：驗收
1. 跑 §7 全部項目並附截圖。
2. **不得**修改 `ComClass_PRD_v3.md`；**不得**輸出任何憑證；**不得**改後端。

---

## 7. 驗收 checklist

### 7.1 五載具零溢位（每頁、每角色）
- [ ] `390`、`680`、`820`、`1180`、`1440` 五個寬度，`document.documentElement.scrollWidth <= clientWidth`。
- [ ] 沒有靠 `overflow-x: hidden` 過關；沒有水平捲動條（晶片列換行不橫捲）。
- [ ] 底部 Tab Bar 未蓋住內容（Main 有對應 `padding-bottom`）。
- [ ] 摺疊機 680px 雙欄 `gap-6`（24px）避開中線摺痕。

### 7.2 角色裁切（SSOT 第 4 節）
- [ ] 學生在【立即開課】看不到「制定教課計畫／備課管理」。
- [ ] 學生在交流社群看不到「通訊錄選員開會」「群組立即開課」「公告派發」，且 DOM 內不存在這些節點。
- [ ] 學生在內容生態看不到教案編輯、授權設定、複製改編、建立教案。
- [ ] 學生在首頁看不到教師光暈（光暈在【進入課堂】）。
- [ ] 教師在首頁的光暈在【立即開課】，角標為「教師推薦」。
- [ ] 未登入者：Top Bar 只有「免費註冊 / 登入」；沒有旁聽碼輸入框；旁聽碼只在選中受限課程後彈出。
- [ ] 沒有任何「已隱藏教師控制項」之類的提示文字。

### 7.3 熱區與圖示
- [ ] 所有按鈕、連結、晶片、輸入框、分頁、勾選框 ≥ `48px × 48px`（用 Playwright 量測 `getBoundingClientRect()`）。
- [ ] L1 52–72px、L2 24–32px、L3 18–20px，三級尺寸不混用。
- [ ] 四張角色插畫為內聯 SVG、雙色、來自 token；沒有外部圖檔、沒有 emoji 圖示、沒有新圖示套件。

### 7.4 文案與無障礙
- [ ] 可見文案相較現況縮減 ≥ 65%；按鈕只有「圖示＋2–4 字」。
- [ ] 每個 icon-only 按鈕都有 `aria-label`；圖示本身 `aria-hidden`。
- [ ] 沒有 `title` 當唯一說明；沒有括號註釋或兩行說明塞在按鈕裡。
- [ ] 語意完整：對話框 `role="dialog"` + `aria-modal` + 焦點鎖定 + Esc；分頁 `role="tablist"`；選中 `aria-current="page"`；錯誤 `role="alert"`。
- [ ] 用語符合用語表（教室大螢幕、投影畫面、授課畫面、教學活動、複製並改編教案、發布、班級加入碼／課堂代碼／投影配對碼、倍速、快轉 10 秒、後退 10 秒、已看 X%）。

### 7.5 深淺與色彩
- [ ] R1 九頁全部淺色；沒有任何深色區塊。
- [ ] 沒有硬編碼色碼（ESLint 綠 + grep 零命中）。
- [ ] 文字對比符合 §1.3；淡底文字用 `strong`；狀態膠囊用「淡底＋主文字＋色點」。
- [ ] 焦點環 3px `--accent-primary` + 2px 偏移，五個寬度都看得見。
- [ ] 既有 `projector`／`field` 深色主題未被改動；角色色未用於該兩頁。

### 7.6 既有功能不退化（含 E2E 錨點）
- [ ] `tests/e2e/m3.5-role-portals.spec.ts` 全綠，特別是：
  - [ ] `/` 有 heading「智慧互動教室與線上學習平台」。
  - [ ] `/` 有文字完全等於「教師／學校登入」「學生進班」「家長登入」。
  - [ ] `/` 有可及名稱含「匿名進班（免登入）」的連結。
  - [ ] `/login` 的欄位標籤「學校名稱」「學校代號」「教師姓名」「電子郵件」「密碼」與按鈕「註冊並開始備課」不變。
  - [ ] 註冊後 `/school` 出現「學校工作台」；`/teacher` 出現文字完全等於「教師工作台」。
  - [ ] `/login?role=student` 有連結「使用 6 碼課堂代碼免登入」。
  - [ ] 未知路由回到 `/` 並出現上述 heading。
- [ ] `tests/e2e/m1-classroom-loop.spec.ts` 全綠：授課畫面仍有「課堂代碼 XXXXXX」文字；`/join` 仍有 `getByLabel('課堂代碼')` 的單一輸入框。
- [ ] `tests/e2e/fcp.spec.ts` 全綠：`/` 冷啟動 FCP < 2000ms。
- [ ] 既有 20 個角色頁的資料流、路由、按鈕文字未被更動（登入／課程／教案／課堂／錄影／補課／學校／家長）。
- [ ] 既有 `RoleGuard` 行為不變（未登入進 `/teacher` 等仍轉 `/login`）。

### 7.7 品質閘門
- [ ] `pnpm check:licenses`、`pnpm check:zh-hant`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm test:e2e` 全綠。

### 7.8 截圖清單（交付時附上）
- [ ] 登入前首頁 × 5 寬度。
- [ ] 登入後首頁 × 5 寬度 × 2 身分（教師、學生）。
- [ ] 交流社群 × 2 身分（教師有控制項、學生無控制項；可用測試 fixture）。
- [ ] 內容生態 × 2 身分。
- [ ] 班級管理／我的學習 × 5 寬度。
- [ ] 行政／家長 × 2 寬度（820、390）。
- [ ] 空狀態、載入、錯誤各一張。
- [ ] 焦點環與 6 碼旁聽碼彈窗各一張。

---

## 8. R1 不做（留 R2／R3，避免範圍膨脹）

| 項目 | 歸屬 | R1 的界線 |
| --- | --- | --- |
| 雙教室分家完整版（一般教室 90% 廣播主畫布／線上教室深色 Meet） | R2 | R1 只保留開課選項與導向 `/teacher/sessions` 的過渡行為 |
| 共用電子白板（多色筆、雷射筆淡出、多頁畫布、匯出 PDF／PNG） | R2 | R1 不渲染白板按鈕、不引入 Excalidraw UI |
| 線上教室深色 token（`--meet-*`） | R2 | R1 不新增任何深色 token |
| 旁聽完整流程（選課 → 彈碼 → 驗證 → 進班）與 AI 推薦資料串接 | R2 | R1 只交付視覺、元件與空狀態 |
| 學校視覺化週課表 | R3 | R1 不做週課表格線 |
| `module_flags` 控制面板（開關、兩層繼承設定） | R3 | R1 只做 `ModuleGate` 與唯讀「模組狀態」 |
| 行政端 72px Icon Rail 化 | R3 | R1 沿用既有側邊欄 |
| 家長端白話報告完整版、學習歷程匯出包 | M8A | R1 不動既有家長報告 |
| 自我評測與錯題本、自主學習計畫、同儕互評 | M8.5 | R1 不渲染預告卡 |
| 教案市集商業授權、懸賞、分潤 | Hub-Commerce | R1 不渲染 |
| 批次授權表單（一次改多份教案的公開範圍／授權） | 未排程 | R1 只做唯讀清單＋前往編輯器 |
| 全站手動深淺切換偏好 | 未排程 | R1 不做 |

---

## 9. 後端相依與缺口（實作前必須確認）

| # | 缺口 | 影響頁面 | R1 的處理 |
| --- | --- | --- | --- |
| 1 | `GET /api/v1/lessons/public` 需登入且需教師身分（`requireAuth` + `requireTeacher`） | 登入前首頁櫥窗、學生內容生態 | 櫥窗與學生頁顯示空狀態；需後端提供免登入／學生可讀的公開端點 |
| 2 | 沒有公開即時課清單端點 | 登入前首頁櫥窗、旁聽流程 | 空狀態；需 `GET /api/v1/public/sessions` 之類端點 |
| 3 | 沒有交流社群（群組、訊息、傳檔、通訊錄）API，`apps/realtime` 也沒有聊天訊息型別 | 交流社群 | R1 只交付骨架、裁切與空狀態；資料串接屬 M8.2 |
| 4 | `course_schedules`、`school_calendar_events`、`module_flags` 尚未存在於程式碼（只在文件） | 今日課表、行事曆、模組開關 | 元件先做，資料未就緒時空狀態；前端期望契約見 §5.9 |
| 5 | `POST /api/v1/sessions` 需教師身分，學生無法開課 | 學生【立即開課】 | 保留卡片與兩個選項，後端拒絕時顯示降級說明（待業主確認） |
| 6 | 沒有 AI 推薦端點 | 首頁 AI 推薦分頁 | 空狀態；`ai_tutor` 關閉時整個分頁不渲染 |
| 7 | 旁聽碼驗證端點不存在 | 旁聽彈窗 | 彈窗先做視覺與互動；驗證串接留 R2 |

---

## 10. 決策與待確認

| # | 決策 | 理由 | 狀態 |
| --- | --- | --- | --- |
| D1 | 導覽固定 4 項，既有路由全部保留並映射到晶片 | 既有 20 頁與 E2E 依賴路由 | 已定 |
| D2 | 底部 Tab Bar 門檻 `<768px`（非 520px） | 680px 摺疊機扣掉 Rail 太擠；IA 允許 | 已定，可覆寫 |
| D3 | 行政／家長 R1 沿用既有側邊欄 | 6 項導覽壓成 4 格會遺失功能 | 已定 |
| D4 | 角色色「填色框線用 base、淡底文字用 strong」；狀態膠囊「淡底＋主文字＋色點」 | 對比實算（§1.3） | 已定 |
| D5 | 焦點環用 `--accent-primary`，不用原型 `#2dd4bf` | 原型色對白底 1.86:1 | 已定 |
| D6 | R1 新頁用新 `Card`，不重用 `GlassPanel` | 陰影／圓角不同；平板毛玻璃效能 | 已定 |
| D7 | 學生【立即開課】保留卡片與兩個選項，後端拒絕時降級說明 | 依 SSOT 保留入口，但後端不支援 | **待業主確認**：是否改為先隱藏 |
| D8 | 無資料一律空狀態，不放假資料 | 避免假功能與誤導 | 已定 |
| D9 | 模組開關 R1 只做 `ModuleGate` 與唯讀狀態 | 控制面板屬 R3 | 已定 |
| D10 | 不新增科目色票，封面帶用中性深色 | 避免科目色與角色色混淆、避免新增色相 | 已定 |
| D11 | h1 用「智慧互動教室與線上學習平台」，原型的標語放副標 | 用語表 + E2E 錨點 | 已定 |
| D12 | 「10 秒試玩」R1 為純前端預覽（不建立課堂）；不渲染「試用電子白板」 | 無免登入示範課堂；白板屬 R2 | 已定，深度不足的風險見 §9 |

---

## 附錄 A：可見文案與 `aria-label` 對照（實作時直接取用）

| 位置 | 可見文案 | `aria-label`／隱藏文字 |
| --- | --- | --- |
| Top Bar 品牌 | 班聯網 | 班聯網首頁 |
| Top Bar 使用者膠囊 | 姓名＋身分徽章 | 個人帳號管理與身分切換（目前身分：{身分} {姓名}） |
| 登入前 Top Bar | 免費註冊 / 登入 | 免費註冊或登入 |
| 角色入口磚 | 教師／學校登入｜學生進班｜家長登入｜匿名進班（免登入） | 同可見文字 |
| 首頁主卡 | 立即開課／進入課堂 | 立即開課（{目前身分}主要入口）／進入課堂（已修課直接進班） |
| 首頁角標 | 教師推薦／今日課程／翻轉小老師／選課旁聽 | 同可見文字 |
| 次要入口磚 | 學習交流社群／內容生態與備課市集／公開學習資源探索／班級管理／我的學習 | 同可見文字 |
| 課表牆分頁 | 今日課表／AI 自適應推薦公開課／常用教室 | 同可見文字 |
| 開課彈窗（教師） | 一般教室（軟體廣播＋LMS）／線上教室（多方視訊會議）／制定教課計畫・選教案 | 同可見文字 |
| 開課彈窗（學生） | 小組教室投影展示／發起同學線上討論室 | 同可見文字 |
| 旁聽彈窗 | 輸入旁聽課堂代碼／驗證並進入旁聽 | 旁聽碼第 1–6 碼；整組：旁聽碼 |
| 旁聽錯誤 | 旁聽碼不正確，請確認後再試 | 以 `role="alert"` 宣告 |
| 交流社群（教師） | 通訊錄選員開會／群組立即開課／公告派發 | 同可見文字 |
| 交流社群輸入列 | 傳送 | 附加檔案／傳送訊息 |
| 內容生態晶片 | 我的教案管理／分享與授權／教案市集／影響力證明 | 同可見文字 |
| 教案市集 | 預覽／複製並改編教案 | 公開教案關鍵詞（搜尋框） |
| 我的學習晶片 | 待辦與補課／課前預習／歷史紀錄與錄影／未來行事曆／學習檔案／我的班級 | 同可見文字 |
| 補課 | 後退 10 秒／快轉 10 秒／已看 X%／達 Y% 即完成補課／補課已完成 | 同可見文字 |
| 班級管理 | 班級加入碼／複製 | 複製班級加入碼 |
| 行政／家長 | 學校行政治理／家長關懷端 | 同可見文字 |
| 空狀態（通用） | 標題＋一行說明＋最多 2 個按鈕 | 說明文字以 `aria-describedby` 關聯 |
| 載入 | （骨架） | 載入中 |
| 錯誤（通用） | 無法載入{區塊名稱}／重試 | 以 `role="alert"` 宣告 |
