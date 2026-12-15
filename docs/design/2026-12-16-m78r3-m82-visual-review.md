# M7.8 R3＋M8.2 實作後視覺審查（替代驗證紀錄，2026-12-16 更新）

- 分支：`feat/m78r3-m82-community`
- 範圍：學習交流社群（教師／學生）、全校視覺化週課表、校務行事曆管理、學習模組開關（14 鍵＋學段預設）
- 本文件對應 t1 對 PR #131 的 P0×8＋P1×6 驗收修正後版本。

## 1. M4 審查執行與 429 記載（如實）

- 第一次派工 `minimax-m4`（子代理 `m78r3-m82-m4-review`）：遇 `Provider rate limit exceeded (rate_limit_error, 429): 已達 Token Plan 用量上限`（重試 3 次），未產出報告。
- t1 回饋後再次派工 `minimax-m4`（子代理 `m78r3-m82-m4-review-2`）：M4 已實際載入最新截圖（`community-teacher-1180/1440`、`community-student-680/820/1180/1440`、`school-schedules-680` 等）並讀取程式碼，但在完成報告前再次遇同一 Token Plan 429（重試 3 次），**未寫出審查檔**。
- 依 t1 指示「若仍遇 429 則由 t6 完成並如實更新視覺審查文件，嚴禁假造審查」：本文件不冒充 M4 結論，改列 t6 依 M4 視覺規格與 t1 回饋完成的替代驗證與修正對照，並保留待額度恢復後由 M4／業主補做主觀審美複核。

## 2. 替代驗證：最新 Playwright 5 載具實拍＋WCAG AA

- 測試：`tests/e2e/m78r3-m82.spec.ts`（已依 t1 回饋補強，見 §3）。
- 最新截圖：`docs/design/m78r3-m82-screenshots/`，25 張（5 頁面 × 390／680／820／1180／1440）；量測：`visual-metrics.json`。
  - 水平溢位：25 組皆 `scrollWidth <= clientWidth + 1` 且 `bodyScrollWidth <= clientWidth + 1`（0 違規）。
  - WCAG 2.1 AA 對比度（瀏覽器內逐文字節點實算）：25 組共 0 違規。
- E2E 已驗證：
  - 教師社群：群組列表→群組排序（兩個 sortOrder 皆 0 時交換並寫回連續索引 0/1）→進入群組→學生訊息有「置頂此訊息」與「移除此訊息（保留稽核紀錄）」操作鈕，且可置頂／撤銷置頂→教師控制項（群組立即開課／發布置頂公告／公告模式／延長設定關閉時間／通訊錄選員建群）→送出訊息→檔案庫顯示 ready 附件。
  - 學生社群：可發起同班小組討論→進入群組→無教師控制項→送出訊息。
  - 教師排課：`/teacher/schedules` 載入自己的週課表；「新增排課」表單的班級下拉可選到自己的班級。
  - 學校週課表：全校課表載入、展開 9–16 節顯示第 16 節。
  - 學校行事曆：活動顯示；月檢視事件按鈕 bounding box 全部落在所屬日期格內（不跨格蓋鄰日）；同步到手機日曆彈窗（iPhone webcal／Google 日曆／下載 .ics／下載校內 .ics）可見。
  - 模組開關：14 鍵載入、`student_group_start` 狀態反映、學段一鍵預設按鈕可見、學校端不出現「繼承全校預設」標籤。
- 靜態／規範：`pnpm lint` 全量通過（`comclass/no-hardcoded-color`、`comclass/no-linear-easing` 0 違規）；`pnpm typecheck`、`pnpm test --force`、`pnpm check:zh-hant`、`check:env-contract`、`check:licenses`、`pnpm --filter @comclass/web build` 全過；web RTL 198 tests（含新增 12 項 P0/P1 修正測試）。

## 3. t1 驗收回饋修正對照

### P0（8 項）
1. **Caddy `/ws/community/*`**：`deploy/self-hosted/Caddyfile` 新增 `handle /ws/community/*` → `realtime:3002`（`lb_policy uri_hash`，比照白板）。
2. **公告模式上傳／附件重複綁定**：
   - `POST /groups/:id/attachments` 與 `POST .../finalize` 改 `assertCanPost(resolved.group, resolved.isTeacher)`；公告模式學生上傳／finalize 回 403。
   - 發訊 API 與 Realtime `createCommunityMessagePersister` 拒絕 `attachment.messageId !== null`（409）與 `attachment.status === 'failed'`（409）；API 整合測試與 Realtime DB 測試已覆蓋。
3. **排課同教師撞堂**：`assertScheduleNoConflict` 改先取目標班級實際授課教師（`courseEnrollments` teacher/co_teacher，空則 fallback `courses.createdBy`），再查其組織內其他班級同時段排課；新增行政排課 409 `conflictType: teacher` 與 allowConflict 測試。
4. **ClamAV profile／冒煙腳本對齊**：`.env.self-hosted.example` 設 `COMPOSE_PROFILES=scan`、`CLAMAV_HOST=clamav`；`scripts/smoke-self-hosted.sh` 產 env 加 `CLAMAV_HOST=clamav` 並以 `--profile scan` 執行；`deploy-local.sh`／`deploy-pull.sh`／`restore.sh` 加 `--profile scan`；README／進度文件 profile 名稱統一為 `scan`。
5. **社群輸入列懸浮**：`ChatComposer.tsx` 桌機 `lg:static`，手機 sticky 偏移加 `+12px` 安全留白（`bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+12px)]`），不再壓住訊息／操作鈕或被底欄裁切。
6. **行事曆月檢視跨格**：`CalendarMonthView.tsx` 日期格 div、日期按鈕、ul、li、事件按鈕補 `min-w-0 w-full overflow-hidden`，標題 span `min-w-0 flex-1 truncate`；E2E 驗證事件按鈕不超出日期格。
7. **教師操作學生訊息**：`MessageItem.tsx` `hasActions` 改為 `!isDeleted && (canPin || canUnpin || canEdit || canRecall || canRemove)`；RTL＋E2E 驗證。
8. **4 項核心互動**：
   - 群組排序：`handleMove` 重排後連續索引 0..N-1 逐筆 PATCH（值未變略過），失敗回滾；RTL＋E2E 驗證。
   - 教師排課班級：`SchedulePageView.tsx` 對 `role !== 'student'` 載入 `listCourses`；RTL＋E2E 驗證下拉。
   - 學生建群 autoCloseAt：`CreateCommunityGroupSchema` 與 `POST /community/groups` 支援可選 `autoCloseAt`；前端建群直接帶入，移除事後教師 PATCH；API＋RTL 驗證。
   - 課程覆寫只標實際鍵：新增 `toPartialModuleFlags`，`CourseModuleFlagsPanel.tsx` 改用以解析 `courseModuleFlags`；RTL 驗證。

### P1（6 項）
1. **附件掃描同步與清除原始檔**：Worker `ready`／`quarantined` 後刪除 `originalKey`，`cleanupExpiredCommunityAttachments` 同時刪除 `originalKey` 與 `s3Key`；前端對 `pending`／`scanning` 附件每 2 秒輪詢 `GET /community/attachments/:id` 並更新訊息與檔案庫（Worker 測試＋RTL fake timers 驗證）。
2. **置頂公告去重與 WS 同步**：`PinnedStack.tsx` 排除教師公告（`kind==='announcement'` 或 `pinnedAnnouncement.id`）；`CommunityWorkspace.tsx` 收到 `pin.created`／`pin.removed` 與本地操作後同步 `messages.pinId`、`detail.pins` 去重並補正 `pinnedAnnouncement`。
3. **檔案庫分頁游標**：`FileLibraryPanel` `onLoadMore` 傳 `before: files[files.length - 1]?.createdAt`。
4. **下課總結一鍵建群**：`LeadConsolePage.tsx` 課堂 ended 顯示「建立課堂交流群組」按鈕 → `createCommunityGroup({ sessionId })` → 導向 `/teacher/community`（教師授課畫面；學生無此入口）。
5. **Lazy 補建建立者**：`ensureCourseCommunityGroupForUserEnrollments` 以 `courses.createdBy` 傳入 `ensureCourseCommunityGroup`；API 測試驗證學生觸發 lazy 補建後 `createdBy` 為教師且補齊教師成員。
6. **視覺細節**：自己訊息氣泡依 `senderRole` 分色（學生 `bg-role-student`、教師 `bg-role-teacher`）；學校端 `ModuleFlagsPanel` 不顯示「繼承全校預設」；`ChatHeader` 返回鈕 `lg:hidden`；`ScheduleSlotCard` compact 模式不重複班級名稱（單日卡僅 `ScheduleDayList` h2 顯示一次）。

## 4. 結論

- **自動化替代驗收：PASS**（最新 25 組零水平溢位、0 WCAG AA 對比度違規；新增 P0/P1 RTL／API／Realtime／Worker／E2E 測試通過；全量本地閘門通過）。
- **M4 主觀視覺審查：仍待補**（兩次派工皆在讀取檔案／截圖後遇供應商 Token Plan 429，未能產出報告；本文件如實記載，未假造 M4 結論）。業主可直接檢視 `docs/design/m78r3-m82-screenshots/` 最新 25 張截圖，或待額度恢復後補做 M4 審查。
