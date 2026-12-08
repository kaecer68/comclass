# ComClass M2 whiteboard-sync implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立 M2 協作白板的 CRDT 同步基座，讓 Excalidraw-like 元素可用 Yjs 文件穩定合并、排序、刪除與重建。

**Architecture:** 新增 `packages/whiteboard-sync`，以 `Y.Doc` 為同步單元，使用 `Y.Map<elementId, element>` 保存元素與刪除墓碑，使用 `Y.Array<elementId>` 保存繪圖順序；對外提供純 TypeScript adapter API，後續由 Hocuspocus / web 終端接入。

**Tech Stack:** TypeScript, Vitest, Yjs

**Spec:** `docs/architecture.md`、 `docs/ADR.md` ADR-004、 `docs/roadmap.md` M2

## Global Constraints

- 全倉授權維持 `AGPL-3.0-only`；新增依賴必須通過 `pnpm check:licenses`。
- `packages/contracts`、`packages/design-tokens` 不得依賴內部套件；`whiteboard-sync` 只處理白板同步，不處理 API 權限或 UI 渲染。
- 禁止把圖片/PDF Base64 寫入 Y.Doc；本切片只接受可序列化元素物件。
- 伺服器端角色投影規則不變；白板匿名/唯讀權限在後續 Hocuspocus 任務處理。

## Review Focus

- 兩個 client 同時新增不同元素時，合併後不得遺失或重複。
- 元素刪除必須保留可同步的墓碑，不能從 Y.Doc 靜默消失。
- 多元素排序必須以 Y.Array 順序重建，不能用不穩定的物件列舉順序。
- 同一元素被 concurrent 更新時，Yjs 最後寫入者支配，但元素不得損壞。

---

### Task 1: `packages/whiteboard-sync` CRDT adapter

**Files:**
- Create: `packages/whiteboard-sync/package.json`
- Create: `packages/whiteboard-sync/tsconfig.json`
- Create: `packages/whiteboard-sync/vitest.config.ts`
- Create: `packages/whiteboard-sync/src/index.ts`
- Create: `packages/whiteboard-sync/src/yjs-adapter.ts`
- Test: `packages/whiteboard-sync/src/__tests__/yjs-adapter.test.ts`

**Interfaces:**
- Consumes: `yjs`
- Produces:
  - `WhiteboardElement`
  - `createWhiteboardDoc(elements?: WhiteboardElement[]): Y.Doc`
  - `applyWhiteboardElements(doc: Y.Doc, elements: WhiteboardElement[]): void`
  - `reorderWhiteboardElements(doc: Y.Doc, orderedIds: string[]): void`
  - `readWhiteboardState(doc: Y.Doc): { elements: WhiteboardElement[]; deletedElementIds: string[] }`

- [x] **Step 1: Write the failing adapter tests**

```ts
expect(readWhiteboardState(createWhiteboardDoc()).elements).toEqual([]);
expect(merge of two concurrent docs).toHaveLength(2);
expect(deleted element id).toEqual(['deleted-id']);
expect(reordered ids).toEqual(['b', 'a']);
```

- [x] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @comclass/whiteboard-sync test`
Expected: FAIL because package/API does not exist.

- [x] **Step 3: Implement the adapter in `packages/whiteboard-sync/src/yjs-adapter.ts`**

Use `doc.getMap<WhiteboardElement>('elements')` and `doc.getArray<string>('order')`; updates must run inside a single `doc.transact(...)`.

- [x] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @comclass/whiteboard-sync test`
Expected: PASS.

- [x] **Step 5: Run repo gates**

Run: `pnpm typecheck && pnpm lint && pnpm check:licenses`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add packages/whiteboard-sync pnpm-lock.yaml
git commit -s -m "feat(whiteboard): add yjs whiteboard sync adapter"
```

---

### Task 2: Realtime whiteboard auth and Hocuspocus endpoint

**Files:**
- Create: `apps/realtime/src/whiteboard-auth.ts`
- Create: `apps/realtime/src/whiteboard-server.ts`
- Create: `apps/realtime/src/__tests__/whiteboard-auth.test.ts`
- Modify: `apps/realtime/src/ws-gateway.ts`
- Modify: `apps/realtime/package.json`

**Interfaces:**
- Consumes: `getWhiteboardAccess`, `Hocuspocus`, existing JWT session token claims
- Produces:
  - `GET /ws/whiteboard/:sessionId`
  - Observer connections run with Hocuspocus `connectionConfig.readOnly = true`
  - Whiteboard Y.Doc states persist in realtime-process memory for the current process lifetime

- [x] **Step 1: Write failing whiteboard auth policy tests**
- [x] **Step 2: Implement `getWhiteboardAccess`**
- [x] **Step 3: Implement Hocuspocus auth/store/load adapter and Fastify WebSocket attach helper**
- [x] **Step 4: Mount `/ws/whiteboard/:sessionId` in `buildRealtimeApp`**
- [x] **Step 5: Run realtime tests, typecheck, repo gates, and Playwright smoke**
- [ ] **Step 6: Commit**
