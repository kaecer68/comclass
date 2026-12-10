# ComClass M6-A／M6-B 驗收審查

日期：2026-12-10

審查者：**deepseek-v4.1-flash**（本次替代審查）

替代原因：依本次任務指示，原定 MiniMax-M4 與 kimi-k3 曾嘗試，但供應商回 **429 額度上限**而失敗；本報告由 deepseek-v4.1-flash 完成。檔名標示實際審查者 `...-dsf.md`，避免與 k3 混淆。

審查基線：`main` `f7ed351`（`fix(web): hide revoke action for revoked BYOK keys and record M6-D production verification (#69)`）。

審查範圍：

- M6-A：migration 0018、`apps/api/src/modules/ai/{registry,byok,byok-routes,registry-routes,safety}.ts` 與測試、PR #62。
- M6-B：migration 0019、`apps/api/src/modules/ai/{tutor,tutor-routes,llm}.ts` 與測試、`apps/web/src/components/AiTutorPanel.tsx`、`LeadConsolePage.tsx`、PR #63／#64。
- M6-C／M6-D 只作背景，**沒有**當成 M6-A／M6-B 的驗收證據。

審查方式：唯讀程式碼審查、DB 目錄檢查、實際執行 typecheck／lint／test，以及三個跑完即刪的暫存 vitest probe（stage mapping、LLM throw/null、BYOK at-rest）。沒有修改程式、沒有改 PRD、沒有部署、沒有呼叫真實模型、沒有印出任何 secret。

## 結論

**Conditional Accept（有條件接受）**

- M6-A／M6-B 的主體設計與大部分實作可接受；registry、BYOK、RLS、安全前置／後置、稽核與 UI 基本結構都有實際證據。
- **但 M6 Exit Gate 目前不能宣告通過**：`stageFromGradeBand` 會把「一年級」「五年級」「Grade 5」等國小標籤映射成 `junior`，在有 junior–high 核准模型的正式 registry 下，會把國小課堂路由到**未涵蓋 elementary 的模型**。這是 P1，直接命中 Roadmap 的「小學學段帳號無法路由至未核准模型」閘門。
- LLM `throw` 路徑會回 500 且不寫 audit（M4 的觀察成立），但現行唯一 production client 會把例外吞成 `null`，因此判定 **P2**；若專案要求「任何 LLM 失敗都必須有稽核」，則應升為 P1。

> **放行條件**：修正 P1、補上對應測試，重跑 `pnpm typecheck && pnpm lint && pnpm test --force` 全綠後，才可把 M6 Exit Gate 標記為通過。P2 建議在同一修補視窗內處理。

---

## 0. 放行前必看（release-blocking）

### P1 — `stageFromGradeBand` 對國小標籤 fail-open，會繞過「小學不可路由未核准模型」

**證據（實際函式輸出）**

以 `apps/api/src/modules/ai/tutor.ts` 的實際 `stageFromGradeBand` 執行：

| 輸入 | 實際輸出 | 判定 |
|---|---|---|
| `國小` | `elementary` | 正確 |
| `小一` | `elementary` | 正確 |
| `一年級` | `junior` | **錯誤（應為 elementary）** |
| `五年級` | `junior` | **錯誤（應為 elementary）** |
| `國中` | `junior` | 正確 |
| `七年級` | `junior` | 正確（但只是 fallback 命中） |
| `高中` | `high` | 正確 |
| `高一` | `high` | 正確 |
| `Grade 5` | `junior` | **錯誤（應為 elementary）** |
| 空字串 `''` | `junior` | **fail-open（應 fail closed）** |
| `Junior High` | `high` | 額外錯誤（`high` 先於 `junior` 比對） |

**程式碼位置**：`apps/api/src/modules/ai/tutor.ts:31-38`（`includes('小')`、`includes('高')`、`includes('中')`、最後 `return 'junior'`）。呼叫點在 `tutor.ts:128-129`。

**端到端重現（暫存 probe，實際走 HTTP 路由與 registry）**

建立一筆 `tutor_socratic`、`min_stage=junior`、`max_stage=high`、`approved`、`enabled` 的 registry 列（等同正式種子 `docs/seed/ai-registry.sql` 的 MiniMax-M3.1-Flash 設定），再以不同 `gradeBand` 建教案、開課、開啟 AI 助教、以學生 participant 呼叫 `POST /api/v1/ai/tutor`：

| 教案 `gradeBand` | HTTP | 實際行為 |
|---|---|---|
| `國小` | `503 AI_MODEL_UNAVAILABLE` | 正確 fail closed，LLM 呼叫 0 次 |
| `一年級` | `200` | **錯誤：選到 junior–high 模型，LLM 呼叫 1 次** |
| `五年級` | `200` | **錯誤：同上** |
| `Grade 5` | `200` | **錯誤：同上** |

**影響**

1. `LessonCreateSchema` 的 `gradeBand` 是 `z.string().min(1)`（`packages/contracts/src/api-dtos.ts:59`），不是列舉；API、匯入、fork 或外部客戶端都能送入「一年級」「五年級」「Grade 5」。UI 下拉目前只送「國小／國中／高中」，但這不是後端保證。
2. 正式種子只有 `tutor_socratic` 的 junior–high approved 列（`docs/seed/ai-registry.sql:6-9`）。因此上述標籤會直接選到該列，讓國小課堂使用未核准於 elementary 的模型。
3. 這違反 Roadmap M6 的硬閘門「小學學段帳號無法路由至未核准模型」（`docs/roadmap.md:43`）與 M6 計畫退出閘門（`docs/superpowers/plans/2026-12-10-comclass-m6.md:9`）。
4. 同一個 bug 也會讓 `Junior High` 被映射成 `high`，把國中內容送到高中階段的路由；以及讓 lesson 找不到（`lesson?.gradeBand ?? ''`）時默認 junior，而不是 fail closed。

**建議修法**

- 先把 `gradeBand` 正規化：辨識 `國小／小學／小一`～`小六`、`一年級`～`六年級`、`Grade 1`～`Grade 6`、`Elementary` 為 `elementary`；`國中／國一`～`國三`、`七年級`～`九年級`、`Junior High` 為 `junior`；`高中／高一`～`高三`、`十年級`～`十二年級`、`High School` 為 `high`。
- 比對順序改為 `junior` 在 `high` 之前，或用單詞邊界，避免 `Junior High` 被 `high` 先吃掉。
- **未知值與空字串一律 fail closed**：回 `elementary`（最嚴格）或直接丟 `AppError(..., 503/400)`。不要默認 `junior`。
- 更根本的做法：把 `gradeBand` 在 API 契約與 DB 收斂成列舉，或建立 `grade_band → stage` 的對照表；若要保留自由文字，至少要做上述映射與測試。
- 補測試：`國小`、`小一`、`一年級`、`五年級`、`國中`、`七年級`、`高中`、`高一`、`Grade 5`、空字串、`Junior High`；再加一個「`gradeBand=一年級`＋只有 junior–high approved 模型 → 503 且 LLM 0 次」的整合測試。

### P2 — LLM `throw` 路徑回 500 且 audit 沒有增加（M4 觀察成立）

**實際 probe（同一個暫存 test，fake LlmClient）**

| LlmClient 行為 | HTTP | error code | LLM 呼叫次數 | audit 增量 |
|---|---|---|---|---|
| `chatWithModel` 回 `null` | `503` | `AI_UNAVAILABLE` | 1 | **+1**（`llm_call_failed`） |
| `chatWithModel` 丟出 `Error` | `500` | `INTERNAL_ERROR` | 1 | **0** |

**原因**

- `apps/api/src/modules/ai/tutor.ts:164-171` 直接 `await deps.llm.chatWithModel(...)`，沒有 `try/catch`；例外往上拋。
- `apps/api/src/app.ts:111-140` 的 error handler 對非 `AppError`、非 Zod 的例外回 `500 INTERNAL_ERROR`。
- `writeAudit` 只在 `raw === null` 之後才呼叫（`tutor.ts:172-183`），所以 throw 時完全沒有 audit。
- 現行 production 的唯一 client `createLlmClient` 在 `apps/api/src/modules/ai/llm.ts:40-73` 把所有 fetch／parse 例外都吞成 `null`，因此 production 目前走的是「503＋audit」那條；throw 路徑只在注入自訂 `LlmClient`（測試、未來替換 client）時可達。

**判定**

**P2（防禦性缺口）**。不阻擋目前 production 的行為，但與 `tutor.ts:67` 的註解「即使後續拋錯（如 503）也不遺失紀錄」不完全相符；若 M6 的稽核要求是「任何 LLM 失敗都必須有事件」，則應升為 **P1**。

**建議修法**

```ts
let raw: string | null;
try {
  raw = await deps.llm.chatWithModel(...);
} catch {
  await writeAudit(deps.db, ctx, {
    eventType: 'ai_tutor_chat',
    taskKey: TUTOR_TASK_KEY,
    model: entry.model,
    decision: 'blocked',
    reason: 'llm_call_failed',
    inputHash,
    outputHash: sha16(''),
  });
  throw new AppError('AI_UNAVAILABLE', 'AI 服務暫時無法回應', 503);
}
```

並補一個「fake client throw → 503、audit +1、error code `AI_UNAVAILABLE`」的測試。

---

## 1. Checklist 1：`stageFromGradeBand` 映射

### 1.1 測試結果

已用實際函式（非重寫）執行；輸出如上表。關鍵判定：

- 「一年級」「五年級」被錯映射到 `junior`：**是**。
- 空字串 fail-open 到 `junior`：**是**。
- 國小學段被映射 `junior` 時，會路由到 junior 已核准模型：**是**（端到端 probe：`200`、LLM 呼叫 1 次）。
- 是否違反「小學不可路由未核准模型／fail closed」：**是**。

### 1.2 P 級

**P1**。這是 M6 Exit Gate 的直接反例，不是文件落差。若業主把「任何國小內容送到非 elementary 核准模型」視為零容忍，應升為 P0。

### 1.3 為什麼現有測試沒抓到

`apps/api/src/__tests__/m6-b-ai.integration.test.ts:308` 只測 `gradeBand: '國小'`；`'國小'` 含「小」，所以走正確分支。`m6-a` 只測 registry 的 `stage` 參數，沒有測 `stageFromGradeBand`。因此測試全綠，但非 canonical 國小標籤的破口沒有覆蓋。

---

## 2. Checklist 2：LLM 例外路徑

| 項目 | 結果 | 證據 |
|---|---|---|
| `llm.chatWithModel` 回 `null` → 503 | **通過** | probe：`503 AI_UNAVAILABLE`、audit +1；程式 `tutor.ts:172-183`；既有 `m6-b` 測試的 fake LLM 回 null 路徑 |
| `null` 仍有 audit | **通過** | probe audit 增量 +1；`writeAudit` 寫 `decision=blocked, reason=llm_call_failed` |
| `llm.chatWithModel` throw → 500 | **確認** | probe：`500 INTERNAL_ERROR` |
| throw 仍有 audit | **失敗** | probe：audit 增量 0 |
| 是否影響 production | 目前不影響（`createLlmClient` 全包 try/catch，回 null） | `llm.ts:40-73` |

**P 級：P2**（理由與修法見第 0 節）。

---

## 3. Checklist 3：其餘逐項

### 3.1 Registry：學段路由、approved+enabled、unique

| 檢查 | 結果 | 證據 |
|---|---|---|
| 只選 `enabled=true` 且 `approval_status='approved'` | **通過** | `registry.ts:49-58`；`m6-a` 測試的 pending／disabled 模型不被選 |
| 學段區間 `min_stage <= stage <= max_stage` | **通過** | `registry.ts:59-65`；`m6-a` 測試 elementary 不選 junior-only |
| 找不到回 `null`（fail closed） | **通過** | `registry.ts:66`；`m6-a` 測試空集合回 null |
| unique(task_key, provider, model) | **通過** | migration `0018:24-25`；實際 DB `pg_indexes` 顯示 `ai_task_registry_task_provider_model_uq` |
| 路由輸入的 stage 正確 | **部分失敗** | registry 本身正確；但 `stageFromGradeBand` 把國小標籤送成 junior，見 P1 |

**註**：registry 本身沒有 org 參數；它是平台全域表（migration 註解 `0018:3` 明示不開 RLS）。這與目前設計一致，不是缺陷。

### 3.2 BYOK：AES-256-GCM、只回 metadata、503、無明文

| 檢查 | 結果 | 證據 |
|---|---|---|
| AES-256-GCM | **通過** | `byok.ts:48-57` 使用 `createCipheriv('aes-256-gcm', masterKey, nonce)`、12-byte nonce、auth tag；`unsealKey` `byok.ts:60-67` |
| master key 必須 32 bytes base64 | **通過** | `byok.ts:16-24` |
| 只回 metadata | **通過** | `byok.ts:89-95`、`113-125` 只 select id/label/fingerprint/status/createdAt；`byok-routes.ts:48,57,72` 經 `AiByokMetadataSchema` |
| 未設 `BYOK_MASTER_KEY` → 503 | **通過** | `byok.ts:26-36`；`m6-a` 測試 `BYOK：未設定 BYOK_MASTER_KEY 時回 503` |
| DB 不存明文 | **通過** | 暫存 probe 實際建 key 後讀 raw row：`ciphertextEqPlain=false`、`containsPlain=false`、nonce 12 bytes、tag 16 bytes、fingerprint 正確、`unsealKey` 可還原；另 `ai_byok_keys` schema 沒有明文欄位 |
| 回應不含明文／ciphertext／nonce | **通過** | `m6-a` 測試直接檢查 `listed.body` |

**註**：`revokeKey` 也呼叫 `requireMasterKey()`（`byok.ts:133`），所以未設 master key 時 DELETE 回 503 而不是 404；這與「未設 key 一律 503」一致，但代表撤銷也依賴 master key。不影響本次結論。

### 3.3 前置攔截、後置檢查、audit 只 hash

| 檢查 | 結果 | 證據 |
|---|---|---|
| 前置攔截不呼叫 LLM | **通過** | `tutor.ts:111-125` 在 `chatWithModel` 之前 return；`m6-b` 注入測試 `fake.calls === 0` |
| 前置攔截寫 audit（blocked） | **通過** | `tutor.ts:115-123`；`m6-b` 測試 `reason` 含 `precheck:prompt_injection` |
| 後置檢查最終答案並替換 | **通過** | `safety.ts:141-169`；`m6-b` 測試 fake 回「答案是 42…」→ `flagged=true`、回覆不含 42、audit `flagged` |
| audit 只 hash、不寫全文 | **通過** | `tutor.ts:27-28`、`67-86`；`m6-b` 測試 `JSON.stringify(last)` 不含原訊息，且 `inputHash === sha16(message)` |
| audit 在 LLM throw 時不遺失 | **失敗** | 見 P2 |

**殘餘風險（P3）**：後置檢查是固定字串樣式（`答案是`、`答案為` 等），不是答案比對；像「所以 x=42」或「因此可得 42」不一定命中。M6-C 的 200 題評測有量測，但本次沒有重跑（不能呼叫真實模型），所以只能視為文件宣稱。

### 3.4 Route 權限、FORCE RLS／org 隔離、rate limit

| 檢查 | 結果 | 證據 |
|---|---|---|
| registry API 僅 super_admin | **通過** | `registry-routes.ts:63-75`；`m6-a` 測試 teacher 403、super_admin 200 |
| BYOK API 僅 teacher/org_admin/super_admin | **通過** | `byok-routes.ts:40,55,65` 使用 `requireTeacher`；guard `auth/guard.ts:24-36` |
| audit API 僅 super_admin | **通過** | `audit-routes.ts:16-17`；`m6-d` 測試 org_admin 403、未登入 401 |
| 學生只能存取自己的課堂 | **通過** | `tutor-routes.ts:26-58` 檢查 participant 且 `nodeRole='student'`；`m6-b` 非 participant 測試 403 |
| 教師 PATCH 設定需 canManageSession | **通過** | `tutor-routes.ts:88-104`；`m6-b` 學生 PATCH 403 |
| `ai_byok_keys` FORCE RLS | **通過** | migration `0018:54-59`；實際 DB `relrowsecurity=t, relforcerowsecurity=t` |
| `ai_audit_events` FORCE RLS | **通過** | migration `0018:86-91`；實際 DB 同上 |
| 跨 org 隔離（BYOK） | **通過** | `m6-a` 測試 B 看不到 A、也不能撤銷 A |
| 跨 org 隔離（audit） | **通過** | `m6-d` 測試「跨機構隔離」 |
| rate limit 每 userId 每分鐘 10 次 | **通過（單程序）** | `tutor.ts:206-226`；`m6-b` 第 11 次 429 |

**殘餘風險（P3）**：rate limit 是 module-level `Map`，只在單一 API process 內有效；多 replica 部署時每個 process 各自 10 次/分。另 plan 2.4 提到「每堂上限」，實作只有 per-user，沒有 per-session cap。

### 3.5 UI：匿名隱藏、教師關閉、提示層級、48px／色碼

| 檢查 | 結果 | 證據 |
|---|---|---|
| 匿名／無 JWT 不顯示 | **通過（靜態）** | `AiTutorPanel.tsx:30-32` 取不到 token 直接 return；`settings` 保持 null；`:47` `!settings?.enabled` return null |
| 教師關閉時隱藏 | **通過（初始載入）** | `AiTutorPanel.tsx:47`；後端 `tutor.ts:105-107` 回 403 `AI_TUTOR_DISABLED`；`m6-b` disabled 測試 `fake.calls=0` |
| 提示層級上限 | **通過** | UI 只列 `0..maxHintLevel`（`AiTutorPanel.tsx:88-93`）；後端 clamp `tutor.ts:109`；`m6-b` hintLevel 3 + max 1 → 1 |
| 教師中控台開關／提示上限 | **通過（靜態）** | `LeadConsolePage.tsx:318-347`；下課 `readOnly` 時 disabled |
| 48px 熱區 | **通過（靜態）** | `min-h-12`（Tailwind 3rem = 48px）用於 select、按鈕、checkbox label；textarea `min-h-24` |
| 禁止硬編碼色碼 | **通過** | 三個變更檔無 hex；`pnpm lint` 的 `comclass/no-hardcoded-color` 全綠 |

**殘餘風險（P3）**：

- 學生面板只在 mount 時抓一次 settings；教師在課堂中關閉 AI 後，學生端不會即時隱藏，下一次送出才會收到 403。後端安全無虞，但 UX 會顯示錯誤直到重新載入。
- `LeadConsolePage.updateAiSettings` 只有 `try/finally`、沒有 `catch`（`LeadConsolePage.tsx:221-231`）；PATCH 失敗時是 unhandled rejection，沒有 toast 或回滾提示。
- `AiTutorPanel` 與 `LeadConsole` 的新增 AI 控制沒有對應的 web 自動化測試（現有 web 37 測試沒有 AI 面板案例），目前只有 typecheck／lint 與靜態審查。

---

## 4. 實跑結果與測試數核對

### 4.1 指令

```bash
pnpm typecheck
pnpm lint
pnpm test --force
```

### 4.2 結果

| 指令 | 結果 |
|---|---|
| `pnpm typecheck` | **exit 0**；turbo 15/15 tasks successful，15 cached |
| `pnpm lint` | **exit 0**；`eslint .` 無錯誤 |
| `pnpm test --force` | **exit 0**；14/14 tasks successful，0 cached |

測試數（`pnpm test --force` 實際輸出）：

| 套件 | 結果 |
|---|---|
| `@comclass/api` | 24 files、**74 tests passed** |
| `@comclass/web` | 9 files、**37 tests passed** |
| `@comclass/contracts` | 5 files、**27 tests passed** |
| `@comclass/db` | 2 files、8 tests passed |
| `@comclass/worker` | 6 files、23 tests passed |
| `@comclass/realtime` | 13 files（2 skipped）、26 passed／2 skipped |
| `@comclass/ui` | 1 file、3 tests passed |
| `@comclass/offline-sync` | 1 file、6 tests passed |
| `@comclass/whiteboard-sync` | 1 file、7 tests passed |

與進度文件宣稱核對：

- `docs/progress/2026-12-10-m6-progress.md` 的 M6-D 段宣稱「api 74、web 37、contracts 27」：**完全吻合**。
- M6-A 段宣稱「api 53（新增 7）」：M6-A 測試檔實際有 7 個 `it`；目前 api 74 是後續 M6-B／M6-D 累加，合理。
- M6-B 段宣稱「api 61（新增 8）」：M6-B 測試檔實際有 8 個 `it`；與 53+8=61 吻合。
- 測試環境使用本機 `comclass_test` PostgreSQL；LLM 全部是 fake，沒有呼叫真實模型。

### 4.3 暫存 probe（跑完即刪，`git status` 乾淨）

| Probe | 觀察 |
|---|---|
| stage mapping | `國小`→elementary、`小一`→elementary、`一年級`→junior、`五年級`→junior、`國中`→junior、`七年級`→junior、`高中`→high、`高一`→high、`Grade 5`→junior、`''`→junior |
| route + registry | `國小`→503、calls=0；`一年級`→200、calls=1；`五年級`→200、calls=1；`Grade 5`→200、calls=1 |
| LLM null | 503 `AI_UNAVAILABLE`、calls=1、audit +1 |
| LLM throw | 500 `INTERNAL_ERROR`、calls=1、audit +0 |
| BYOK at-rest | ciphertext≠plaintext、不含明文、nonce 12 bytes、tag 16 bytes、fingerprint 正確、unseal 還原成功 |

## 5. Findings 清單

| ID | P | 標題 | 重現 | 影響 | 建議 |
|---|---|---|---|---|---|
| **P1-1** | **P1** | `stageFromGradeBand` 把國小標籤映射成 junior | `一年級`／`五年級`／`Grade 5` → junior；route probe 200、calls=1 | 國小課堂使用 junior–high 核准模型，違反 M6 Exit Gate | 正規化＋未知值 fail closed＋補測試（見第 0 節） |
| **P2-1** | **P2** | LLM throw 回 500 且無 audit | fake client throw → 500、audit +0 | 稽核缺口；目前 production client 不會 throw | try/catch、寫 `llm_call_failed` audit、回 503；補測試 |
| P3-1 | P3 | `AiTutorRequestSchema` 允許 `lessonId`，路由卻回 400 | `m6-b` 的 lessonId-only 測試回 400 | 契約與行為不一致；遵循契約的客戶端會失敗 | 收斂 schema 只允許 sessionId，或補 lessonId 路由 |
| P3-2 | P3 | rate limit 只在單 process、只有 per-user | `tutor.ts:206-226` | 多 replica 時限制倍增；plan 的每堂上限未落地 | 改 Redis／集中式限流；補 per-session cap（若需要） |
| P3-3 | P3 | 教師中途關閉 AI，學生面板不即時隱藏 | `AiTutorPanel.tsx:30-45` 只依賴 mount 抓 settings | 學生看到舊面板，送出才 403 | WebSocket／輪詢同步，或送出 403 後自動隱藏 |
| P3-4 | P3 | 教師 PATCH 失敗無錯誤處理 | `LeadConsolePage.tsx:221-231` 只有 try/finally | unhandled rejection、無使用者回饋 | 加 catch＋toast＋回滾或重抓 |
| P3-5 | P3 | BYOK 尚未接入 tutor | `docs/progress/...:63` 已列已知限制；`tutor.ts` 沒有 `unsealKey` 呼叫 | M6 plan 2.4 的「使用教師 BYOK」未落地；目前全用平台 key | 明確標為 M6 後續，或補接入與測試 |
| P3-6 | P3 | 後置答案洩漏檢查只靠固定字串 | `safety.ts:141-149` | 「x=42」等間接洩漏可能漏判 | 依 M6-C 評測結果補強；不要把目前 regex 當完備 |
| P3-7 | P3 | AI 面板沒有 web 自動化測試 | `apps/web/src/__tests__` 無 AiTutorPanel 案例 | 匿名隱藏／教師關閉／提示層級只靠靜態審查 | 補 1–2 個 render 測試 |

沒有發現 P0。

## 6. 「已驗證為真」vs「無法驗證／僅文件宣稱」

### 6.1 已驗證為真

- `stageFromGradeBand` 的實際輸出與 route 行為（含 junior-only registry 下的 200／503 差異）。
- `llm.chatWithModel` 回 null → 503＋audit；throw → 500＋無 audit。
- registry 只選 enabled+approved、學段區間、找不到回 null。
- `ai_task_registry` unique 索引存在。
- BYOK AES-256-GCM at-rest、只回 metadata、503、無明文。
- `ai_byok_keys`／`ai_audit_events` 的 ENABLE＋FORCE RLS；測試 DB 實際旗標為 true。
- BYOK 與 audit 的跨 org 隔離測試通過。
- 前置攔截不呼叫 LLM、後置答案替換、audit 只 hash。
- rate limit 第 11 次 429（單 process）。
- UI 匿名隱藏、教師關閉（初始）、提示層級、48px、無硬編碼色碼（靜態＋lint）。
- typecheck／lint／test 全綠與測試數。

### 6.2 無法驗證／僅文件宣稱

- **M6-C 200 題評測**（core 0/30、總 4.5%）：本次依約束不呼叫真實模型，沒有重跑；只能視為 `docs/progress/2026-12-10-m6-progress.md` 的宣稱。且 M6-C 本來就不作 M6-A／M6-B 的驗收證據。
- **M6-B 生產驗證**（Mac Mini、真實 LiteLLM、注入樣本）：沒有重跑；只讀文件。
- **M6-D 生產驗證**：沒有重跑；只讀文件。
- **多 replica 下的 rate limit**：本次只驗單 process。
- **真實供應商 429／timeout／非 200 行為**：本次用 fake client，沒有打真實 API。
- **production DB 的 RLS 實際狀態**：本次查的是 `comclass_test`，不是 production；migration 文字與測試 DB 均正確，但 production 仍應在部署後用 `pg_class` 再確認一次。

## 7. M6 Exit Gate 差距

Roadmap M6 的三個閘門（`docs/roadmap.md:43`）目前狀態：

| Gate | 狀態 | 說明 |
|---|---|---|
| 標準評測 ≥200 題，總洩答 <5%，30 題核心 0 洩漏 | **未由本次獨立驗證** | M6-C 文件宣稱通過；本次不能呼叫真實模型，故不背書。不得把 M6-C 當 M6-A/B 的證據。 |
| BYOK API 永不含明文 | **通過** | API 回應、DB at-rest、解密 probe 均通過。 |
| 小學學段帳號無法路由至未核准模型 | **未通過** | canonical `國小` 會 fail closed；但 `一年級`／`五年級`／`Grade 5` 會路由到 junior–high approved 模型。P1。 |

**因此：M6-A／M6-B 可 Conditional Accept；M6 Exit Gate 不可宣告通過。** 修正 P1 並補測試後，第三個閘門才成立；第一個閘門仍需以 M6-C 的正式結果為準（且應在可重跑的環境再驗一次）。

## 8. 建議的修補順序

1. **P1（必要）**：修 `stageFromGradeBand`；未知值／空字串 fail closed；`Junior High` 先於 `high`；補單元與整合測試（含 `一年級` + junior-only registry → 503）。
2. **P2（強烈建議）**：`tutorChat` 包 try/catch；throw 時寫 `llm_call_failed` audit 並回 503；補測試。
3. **P3（可排後）**：lessonId 契約、rate limit 集中化／per-session、UI 即時關閉與錯誤 toast、BYOK 接入 tutor、後置檢查補強、AI 面板 web 測試。
4. 修完後重跑 `pnpm typecheck && pnpm lint && pnpm test --force`，再更新本報告或另開一筆複驗。

## 9. 本次執行過的指令與產物

- `git status --short --branch`、`git log --oneline -5`、`git rev-parse HEAD`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test --force`
- `psql` 查 `pg_class`／`pg_indexes`／`information_schema.columns`（只查 test DB）
- 三個暫存 vitest probe（stage mapping、route+registry、LLM null/throw、BYOK at-rest）；跑完刪除，`git status` 乾淨
- 未執行：真實模型呼叫、生產部署、PR 建立／合併、PRD 修改

---

## 複驗（2026-12-10）：P1/P2 修復

複驗者：**deepseek-v4.1-flash**（同一審查者複驗）

複驗分支：`fix/20261210-m6ab-acceptance`

複驗 commit：`04bf6598f94b9a6525cb8a353400f1dfca3ab371`（`fix(ai): fail closed on unknown/primary grade labels and audit LLM exceptions`，HEAD）

修補範圍核對：`git diff e914ffb..HEAD --stat` 只有 3 檔 —— `apps/api/src/modules/ai/tutor.ts`（+75/−16）、`apps/api/src/__tests__/m6-b-stage.test.ts`（新增 29 行）、`apps/api/src/__tests__/m6-b-ai.integration.test.ts`（+91）。沒有其他程式變更。複驗前後 `git status` 均乾淨。

### R1. 跑過的指令與輸出

| 指令 | 結果 |
|---|---|
| `cd apps/api && npx vitest run src/__tests__/m6-b-stage.test.ts src/__tests__/m6-b-ai.integration.test.ts` | **exit 0**；2 files、**30 tests passed**（stage 20、integration 10） |
| `apps/api`：`tsc --noEmit -p tsconfig.json`（強制單套件） | **exit 0** |
| `pnpm typecheck` | **exit 0**；turbo 15/15 successful |
| `pnpm lint` | **exit 0**；`eslint .` 無錯 |
| `pnpm test --force` | **exit 0**；14/14 tasks successful，0 cached |

`pnpm test` 於 `--force` 後重播同一輸入，各套件測試數：

| 套件 | 檔案 | 測試 |
|---|---|---|
| `@comclass/api` | 25 | 96 passed |
| `@comclass/web` | 9 | 37 passed |
| `@comclass/contracts` | 5 | 27 passed |
| `@comclass/db` | 2 | 8 passed |
| `@comclass/worker` | 6 | 23 passed |
| `@comclass/realtime` | 13（2 skipped） | 26 passed／2 skipped |
| `@comclass/ui` | 1 | 3 passed |
| `@comclass/offline-sync` | 1 | 6 passed |
| `@comclass/whiteboard-sync` | 1 | 7 passed |

前一版報告記錄 api 為 24 files／74 tests；本版 +22 tests（`m6-b-stage` 參數化 20 ＋ integration 新增 2）、+1 file，數字吻合。

### R2. P1 — `stageFromGradeBand` 國小標籤 fail-open：已關閉

以實際函式（暫存 vitest probe，跑完刪除）驗證：

| 輸入 | 輸出 | 判定 |
|---|---|---|
| `一年級` | `elementary` | 符合 |
| `五年級` | `elementary` | 符合 |
| `Grade 5` | `elementary` | 符合 |
| `Junior High` | `junior` | 符合（junior 先於 high 比對） |
| `''`／`'   '` | `null` | fail closed |
| `未知學段`／`資優班` | `null` | fail closed（不再默認 junior） |
| `國小`／`小一`／`小二`／`小六` | `elementary` | 無回歸 |
| `國中`／`國三`／`七年級`／`Grade 7` | `junior` | 無回歸 |
| `高中`／`高三`／`十年級`／`Grade 10` | `high` | 無回歸 |

路由與稽核（暫存整合 probe：複製現有 integration 檔，只額外 append 2 個 `it`；跑完刪除，未修改任何受版控檔案）：

| 情境 | HTTP | LLM calls | audit |
|---|---|---|---|
| `gradeBand='未知學段'`，registry 無列 | `503 AI_MODEL_UNAVAILABLE` | 0 | +1；`decision=blocked`、`reason=no_approved_model:unknown`、`model=null` |
| `gradeBand='一年級'`，registry 無列 | `503 AI_MODEL_UNAVAILABLE` | 0 | +1；`reason=no_approved_model:elementary`、`model=null` |
| `一年級／五年級／Grade 5` ＋ junior–high approved 列（受版控測試） | `503 AI_MODEL_UNAVAILABLE` | 0 | 測試斷言 503；`fake.calls===0` |

呼叫端核對：`stageFromGradeBand` 只有一個 production 呼叫點（`tutor.ts:154`），回傳 `null` 即 503；沒有其他呼叫端受型別改動影響。

**P1 判定：已關閉（指定案例）。**

### R3. P2 — LLM throw 未寫稽核：已關閉

- 程式：`tutor.ts` 以 `try { raw = await deps.llm.chatWithModel(...) } catch { raw = null }` 包住；`raw === null` 時寫 `decision=blocked`、`reason=llm_call_failed`、`model=entry.model` 的 audit，再丟 `503 AI_UNAVAILABLE`。
- 受版控測試「LLM throw：503 AI_UNAVAILABLE 且仍寫入稽核」斷言：HTTP 503、error code `AI_UNAVAILABLE`、`fake.calls===1`、audit +1、`decision=blocked`、`reason=llm_call_failed`、`model='m6b-throw-model'`。
- 實跑：上述 30 tests 內含此案，通過。
- 行為差異：production 的 `createLlmClient` 仍把例外吞成 `null`（走 503＋audit）；注入的 client throw 路徑現在也留 audit，兩條失敗路徑都有事件。

**P2 判定：已關閉。**

### R4. 複驗新發現（N1，P2 級）：複合學段標籤仍會誤路由

- 重現（暫存 stage probe，呼叫實際函式）：`高中一年級` → `elementary`、`國中一年級` → `elementary`（預期 `high`／`junior`）。
- 原因：elementary 分支的 `/[一二三四五六]年級/` 先於 `國中`／`高中` 的 token 比對，複合標籤只命中「一年級」子字串。
- 影響：
  - 現行種子只有 junior–high approved 列 ⇒ 這類教案回 503（fail closed，安全但功能受阻）。
  - 若 registry 有 elementary-only approved 列 ⇒ 國中／高中內容會被該模型承接（核准範圍外的路由）。
  - UI 下拉只送 `國小／國中／高中`；但 `LessonCreateSchema` 的 `gradeBand` 仍是 `z.string().min(1)`（`packages/contracts/src/api-dtos.ts:59`），API／匯入可送複合值，機率低但可達。
- 為何不阻擋本次 Accept：指定的 P1／P2 已關閉；此缺陷不是 M6 Exit Gate「小學內容不得路由未核准模型」的反例（方向相反），且現行資料下結果是 fail-closed 503。
- 建議：先比對 `國中／初中／高中／高職` 等學段 token，再比對年級；或對年級 regex 加負向前瞻，排除前面已有 `國中／高中` 的字串。屬小改動，建議與 P3 同批處理。

### R5. 結論更新

- **M6-A／M6-B：Accept（接受）**。P1、P2 依原判定標準已關閉；typecheck／lint／test 全綠。（本段取代上方「結論」的 Conditional Accept。）
- M6 Exit Gate 第三閘門（小學不得路由未核准模型）：以本次測得的標籤集**通過**（`一年級／五年級／Grade 5` fail closed；`國小` 等維持 elementary）。
- 第一閘門（≥200 題評測、<5% 洩答）**仍非本次驗證範圍**，仍以 M6-C 正式結果為準，不因本次複驗改變。
- P3 清單（P3-1～P3-7）不變；新增 **N1（P2）** 列入後續：修 `stageFromGradeBand` 複合標籤的比對順序。
- 複驗未改程式、未開 PR、未合併、未部署；兩個暫存 probe 已刪除，repo 保持乾淨。
