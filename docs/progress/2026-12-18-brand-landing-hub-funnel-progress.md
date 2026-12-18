# 階段 C-1 品牌定錨＋未登入首頁重構＋全站 Hub 雙向導流進度（2026-12-18）

## 分支與範圍

- 分支：`feat/brand-landing-hub-funnel`（自 `main` `86405ec` 切出）。
- 品牌定錨：開放 Open｜協同 Collaborative｜AI 智學 AI-Guided。
- 本批未動 DNS／cloudflared／Hub-Commerce；未合併、未部署 Mac Mini。

## 一、品牌首頁重構（`apps/web/src/pages/LandingPage.tsx`）

- 第一屏 Hero：
  - 眉標 `ComClass 班聯網｜OMO 開放智慧互動教室`
  - 主標題 `One World, One Classroom`
  - 中文副標與白話說明依規格完整呈現。
  - 雙軌 CTA：`逛 Learn Hub 找下週教案` → `/hub`；`了解縣市自架與共創聯盟` → `/hub/alliance`。
  - 右側互動卡改為三大特色 `開放`／`協同`／`AI 智學`，支援手動切換與 `免登入 10 秒體驗三大特色` 自動體驗；移除過時「兩個班一起上課」字眼。
  - 保留角色登入連結列（教師／學生／家長／學校行政／免登入進班）。
- 第二屏「為什麼現在需要班聯網？」：三欄卡片、九項實功能依實碼撰寫，無誇大或「已支援教育雲 OpenID」等寫死字樣。
- 第三屏「公開即時教學與 Learn Hub 活教案精選」：
  - 以 `Promise.allSettled` 同時呼叫 `apiClient.listPublicLiveSessions(null)` 與 `hubApi.listResources({ limit: 4 })`；其中一方失敗不影響另一方顯示。
  - 優先顯示 Learn Hub 精選卡（學科、學段、標題、信任／時長標籤、`試看這堂課` 直連 `/hub/resources/:id`）＋`查看全部教案` → `/hub`。
  - 保留公開即時課卡片、旁聽碼 Modal 與公開教學空狀態；有 Hub 精選時不顯示整塊「精選內容即將推出」。
- 第四屏「角色對號入座」：給老師／給學生與家長／給教網中心與學校三張卡。
- 頁尾信任條：AGPL-3.0-only 開源核心・無廠商鎖定｜純瀏覽器免安裝・相容生生用平板｜符合台灣個資最小化與著作權避風港規範｜支援標準 OIDC 與開放架構。

## 二、全站 Hub 雙向導流

- `TopBar.tsx`：未登入時補桌機精簡連結「探索教案」（`/hub`）與「共創聯盟」（`/hub/alliance`），維持 64px 高度與 `min-h-12` 熱區，窄版隱藏避免擁擠。
- `TeacherDashboardPage.tsx`：新增「班聯網 Learn Hub」卡片與「前往班聯網 Learn Hub 探索或分享教案」→ `/hub`，保留原有 `/teacher/lessons` 入口。
- `TeacherLessonsPage.tsx`：頂部導覽提示與 `market` 分頁補上「前往班聯網 Learn Hub 探索全台免費教案」→ `/hub` 與「15 秒把影片／簡報變互動課」→ `/hub/create`，保留校內教案管理與市集列表。
- `StudentContentPage.tsx`：頂部唯讀導流卡「前往班聯網 Learn Hub 探索公開互動課程」→ `/hub`，未新增任何教師控制項。
- `HubShell.tsx`：頁首新增「進入校內教室」→ `/`，維持零禁用工程字眼。

## 三、測試與視覺

- 更新受主標題影響的測試：`role-gateway.test.tsx`、`m78-r1-ia.test.tsx`、`m3.5-role-portals.spec.ts`、`m7.8-r1-ia.spec.ts`（`One World, One Classroom`）。
- 新增 RTL：`apps/web/src/__tests__/brand-landing-hub-funnel.test.tsx`（9 tests）：品牌 Hero／雙軌 CTA／三特色切換／九項功能／Learn Hub 精選直達／allSettled 互不阻塞／TopBar／教師工作台／教師教案頁／學生內容頁／HubShell 導流與禁用字眼。
- 新增 Playwright E2E：`tests/e2e/brand-landing-hub-funnel.spec.ts`（2 tests）驗證品牌首頁、三大特色切換、Learn Hub 精選直達詳情、TopBar／教師／學生／HubShell 雙向導流。
- 五載具視覺量測：`tests/e2e/brand-landing-responsive.spec.ts` 針對 `landing`、`teacher-dashboard`、`teacher-lessons`、`student-content`、`hub-shell` 五頁 × 390×844／712×1138／820×1180／1180×820／1440×900 截圖與量測，存於 `docs/design/brand-landing-screenshots/`（含 `visual-metrics.json`）；全部零水平溢位、零小於 48px 按鈕、WCAG AA 零違規。
- `deepseek-v4.1-flash-1214` 視覺自審：
  - 初審 `needs_fix`：指出公開首頁與學生端露出本地測試／驗收資料（含時間戳與「測試」字樣）、帳號名稱為 QA 命名、頁尾信任條偏小等 P1／P2。
  - 修正：清理本機測試公開教案資料並在視覺量測腳本建立乾淨示範公開教案、改用人名（王老師／陳同學）、提高頁尾信任條字級。
  - 複審：`pass`（先前 P1 全數修正；僅剩與本批無關的既有空狀態圖示 P2 建議）。

## 四、本地閘門與 E2E

- 全量閘門通過：`check:licenses`、`check:zh-hant`、`check:env-contract`、`typecheck`、`lint`、`pnpm test --force`、`@comclass/web build`。
- 測試統計：contracts 70、db 23、hub-db 2、hub-api 10、api 177、realtime 46（2 skipped）、worker 64、web 329、whiteboard-sync 8、ui 3、offline-sync 6。
- 全量 Playwright E2E：32 passed（chromium 31＋webkit-fcp 1），零失敗、零跳過；FCP < 2s。
