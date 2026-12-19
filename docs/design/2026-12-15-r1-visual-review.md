# R1（M7.8-A）實作後視覺與 UX 複審紀錄

- **審查對象 commit**：`41dbae2`（PR #125，`feat/m7.8-r1-ui-ia`）
- **M4 複審派遣狀態**：已兩度派遣 `minimax-cn/MiniMax-M4`（child `r1fix-visual-review`）。首次已完成程式碼檢查與前端 147 項單元測試，於撰寫報告階段遇 MiniMax Token Plan 429（已達用量上限）；精簡重試仍回 429。
- **替代驗證方式**：依 t1 驗收指示（「若仍遇 429，務必用真實瀏覽器實拍 390px／1180px 截圖確認對比度、留白、外殼與角色色無誤」），由主控以 Playwright Chromium 實拍 `390×844` 與 `1180×900` 並逐一目視與量測；另由 CI 跑完 390／680／820／1180／1440 五載具 E2E。
- **結論**：**PASS（瀏覽器實拍驗證通過；M4 書面報告因額度 429 待補）**。P0 問題 0 項、P1 問題 0 項。

## 一、實拍範圍與結果

| 畫面 | 載具 | 檢查重點 | 結果 |
|---|---|---|---|
| 登入前首頁 `/` | 390×844、1180×900 | 公開即時課／公開教案卡淺色頂條與 flush 貼邊、Hero 單一主按鈕、角色次要連結列、無 6 碼大輸入區塊 | 通過，無水平溢位（390/390、1180/1180） |
| 行政角色切換 `/teacher`（`org_admin`） | 1180×900 | 72px 教師 Icon Rail＋SpaceChips（非 256px 行政側欄）、真實「學校行政」徽章、翡翠綠課表選中態、`md:gap-6` 留白 | 通過 |
| 教師工作台 `/teacher`（`teacher`） | 1180×900 | 教師外殼、今日課表「進入課堂」按鈕、翡翠綠選中態 | 通過 |
| 學生工作台 `/student` | 390×844、1180×900 | 學生天空藍課表選中態、手機 TopBar 角色徽章、底部 4 格 TabBar 亮燈 | 通過，無水平溢位 |
| 公開學習資源 `/student/content` | 1180×900 | 資源卡淺藍頂條貼齊卡片邊緣、白底年段 Chip、深色學科字 | 通過 |

## 二、對比度實測（依 `tokens.css` sRGB 相對亮度計算，WCAG AA 一般文字門檻 4.5:1）

| 組合 | 對比度 | 判定 |
|---|---:|---|
| `text-role-student-strong`（#0369a1）on `bg-role-student-soft`（10% 疊白） | 5.13:1 | PASS |
| `text-role-teacher-strong`（#0f766e）on `bg-role-teacher-soft`（10% 疊白） | 4.76:1 | PASS |
| `text-text-primary`（#102331）on 淺藍色帶 | 13.89:1 | PASS |
| `text-text-primary`（#102331）on 白卡 | 16.07:1 | PASS |
| `text-text-secondary`（#4c6272）on 淺藍色帶 | 5.50:1 | PASS |
| `text-text-secondary`（#4c6272）on 白卡 | 6.37:1 | PASS |

首頁公開櫥窗與學生公開學習資源的深墨黑頂條（`bg-text-primary`）已於 `41dbae2` 移除；`StatusPill`／`Chip` 在淺色帶上改用 `surface="elevated"` 白底，僅輸出單一底色類別。其後 t1 實機截圖複驗發現教師教案市集卡仍殘留一處舊頂條，已於下方第五節的微型收口一併清除，全站不再使用 `.cover-band-shade`。

## 三、外殼、留白與角色色檢查

- `resolveShellSpace(pathname, role)`：`org_admin`／`super_admin` 進 `/teacher*` 時使用教師空間（72px Rail、SpaceChips、底部 TabBar），`/school*` 維持行政側欄；帳號選單徽章仍顯示真實角色。
- `AppShell` 內容區在 `md` 以上為 `md:gap-6`，與 72px Icon Rail 保持明確留白；手機維持 `gap-0`。
- `ScheduleWall` 選中分頁依 `roleTheme(role)`：教師翡翠綠、學生天空藍，實拍確認兩者分明。
- `IconRail`／`TabBar` 以 `spaceForPath` 判定選中態，子頁正確亮燈且首頁不重複亮。

## 四、t1 實機截圖複驗後微型收口（選項 A：R1 乾淨封板）

1. **教案市集卡頂條**：`TeacherLessonsPage.tsx`（`?tab=market`）由 `cover-band-shade ... bg-text-primary`＋一般 `Chip` 改為 `bg-role-teacher-soft`、`text-role-teacher-strong` 與 `<Chip surface="elevated">`，並刪除 `app.css` 中已無引用的 `.cover-band-shade` 定義。
2. **移除重複分頁膠囊列**：移除 `TeacherLessonsPage` 標題卡下方重複的 `role="tablist" aria-label="教案分頁"`（分頁導覽統一由外殼 `SpaceChips` 提供），清理 `LESSONS_TABS`／`selectTab`／`handleTabKeyDown`，並將原 `role="tabpanel"` 改為一般 `<div className="grid gap-4">`，避免懸空 `aria-labelledby="lessons-tab-..."`。
3. **行事曆分類中文化**：`SchoolCalendarCard.tsx` 補上 `general→一般`、`exam→定期評量`、`lecture→公開講座`、`meeting→校務會議`、`activity→校務活動`、`holiday→休假` 對照，未列分類原樣回退。
4. **回歸測試**：`r1-review-fixes.test.tsx` 新增教案市集卡頂條／無重複 tablist 斷言，以及行事曆分類中文化與未知分類回退測試。

## 五、殘留風險

1. **主 bundle 餘裕有限**：`41dbae2` 主 bundle 為 2,087,495 bytes；微型收口後 `index-BXrDurip.js` 為 2,086,409 bytes，仍低於 2,097,152 bytes 的 Workbox 2 MiB precache 上限（餘裕約 10.5 KB）。本次已移除 `tailwind-merge` 避免超限；後續新增 runtime 依賴前需先做路由級 code splitting。
2. **M4 書面複審待補**：待 MiniMax Token Plan 額度恢復後，可補派 M4 產出獨立書面審查意見。

> 2026-12-19 註：登入前首頁依 Gemini 審查新增「單行 6 碼迷你輸入＋進班」（非 6 格大輸入區塊、非旁聽碼），取代原先的文字連結「免登入進班（課堂代碼）」。細節見 `docs/progress/2026-12-19-landing-ux-v2-progress.md`。
