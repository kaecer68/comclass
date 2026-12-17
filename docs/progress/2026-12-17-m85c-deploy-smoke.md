# ComClass M8.5-C 生產部署與三層驗證

日期：2026-12-17
主機：Mac Mini（`kaecer@100.65.194.77`，Tailscale）
網址：https://comclass.goluck.uk/
部署版本：`main` `13b64c7`（PR #141 `daa19ba` ＋生產煙測發現之 replay 熱修 PR #142 `13b64c7`）

## 合併與同步

- PR #141（feat/m85c-unified-bridge，head `a18f835`）已 Squash Merge 至 `main`，merge commit `daa19ba`，已刪除遠端分支。
- 生產煙測第一次執行發現：移交 B 班後 B 班離場，歷史 `bridge.handoff_lead` 事件會把 room 重載的 `leadClassGroupId` 覆蓋回已離場班級，origin host 無法再操作；已以 PR #142（`13b64c7`）修正 `session-loader` replay 守衛（只套用仍 active 的 classGroup）並補 integration test，CI 3/3 綠後 Squash Merge。
- 本機與 Mac Mini `~/workspace/comclass` 皆已同步至 `13b64c7`。
- 部署指令（沿用既有 `--profile scan` 與 `.env`，未輸出／未改動任何密鑰）：
  `deploy/self-hosted/scripts/deploy-local.sh deploy/self-hosted/.env`
- 部署結果：exit 0；`Local build deployment complete: api=comclass-api:latest realtime=comclass-realtime:latest worker=comclass-worker:latest web=comclass-web:latest replicas=2`；migrate 容器執行完成（Exited 0），migration `0034_m85c_classroom_bridge.sql` 已套用。

## 一、容器層（部署後實測）

```
comclass-api-1|Up 50 seconds (healthy)
comclass-caddy-1|Up 44 seconds (healthy)
comclass-clamav-1|Up 35 hours (healthy)
comclass-egress-1|Up 47 hours
comclass-garage-1|Up 47 hours (healthy)
comclass-livekit-1|Up 6 hours
comclass-postgres-1|Up 47 hours (healthy)
comclass-realtime-1|Up 50 seconds (healthy)
comclass-realtime-2|Up 50 seconds (healthy)
comclass-redis-1|Up 47 hours (healthy)
comclass-web-1|Up 16 minutes (healthy)
comclass-worker-1|Up 50 seconds
/comclass-worker-1|running|RestartCount=0
/comclass-livekit-1|running|health=none
livekit error/fatal/panic log count: 0
```

## 二、DB 層（部署後實測）

- `schema_migrations`：`0034_m85c_classroom_bridge.sql` 存在（最新）。
- 三張新表 RLS：

```
session_bridge_invites|t|t
session_class_groups|t|t
session_teacher_whispers|t|t
```

- `comclass_app` 權限：

```
session_bridge_invites|DELETE,INSERT,SELECT,UPDATE
session_class_groups|DELETE,INSERT,SELECT,UPDATE
session_teacher_whispers|DELETE,INSERT,SELECT,UPDATE
```

- 部分唯一索引：

```
uq_bridge_single_lead|CREATE UNIQUE INDEX uq_bridge_single_lead ON public.session_class_groups USING btree (session_id) WHERE (is_current_lead = true)
```

- 函式：`session_bridge_invite_lookup|t`（SECURITY DEFINER，prosecdef=true）。

## 三、功能／安全煙測（隔離暫存資料，測後清理）

使用隔離暫存教師／課程／課堂／跨校組織；主講建立邀請碼，同校與跨校班級加入，驗證權限隔離、偽造 courseId、WS 移交主講與切換積木、移交後 B 班離場、origin 解散、頁面路由，最後刪除全部暫存資料。

實測 20 項全部 PASS：

```
PASS 建立暫存跨校組織與教師
PASS 建立暫存主講課堂
PASS 主講建立聯網邀請碼 [code_len=8]
PASS 同校班級加入聯網
PASS 主講 GET bridge 可見邀請碼
PASS co_teacher GET bridge 回 200 [200]
PASS co_teacher 看不到 invites／inviteCode
PASS 跨校 user token GET bridge 回 403 [403]
PASS 同校非主講 user token GET bridge 回 403 [403]
PASS 跨校偽造他人 courseId 加入回 403 [403]
PASS 跨校班級加入聯網
PASS WS 連線並移交主講給跨校班 [{"connected":true,"snapshots":2,"commands":[{"type":"bridge.handoff_lead","ok":true,"error":null}]}]
PASS 新主講班 WS 可切換積木 [{"connected":true,"snapshots":2,"commands":[{"type":"control.goto_block","ok":true,"error":null}]}]
PASS 移交後 B 班離場回 200（不撞唯一索引） [200]
PASS B 班離場後 origin_host 收回主講 [[["M85C 煙測主講 的班級",true],["同校煙測班 …",false]]]
PASS WS 再移交主講給同校班 [{"connected":true,"snapshots":2,"commands":[{"type":"bridge.handoff_lead","ok":true,"error":null}]}]
PASS 移交後 origin 解散全部聯網回 200 [200]
PASS 解散後僅 origin_host 為主講 [[["M85C 煙測主講 的班級",true]]]
PASS 相關頁面路由回應 200（含 /bridge/join） [{"/bridge/join":200,"/sessions/…/lead":200,"/sessions/…/student":200,"/sessions/…/projector":200,"/login":200,"/":200}]
PASS DB 聯網群組狀態一致 [groups|3;active_groups|1;current_lead|1;]
```

### 清理驗證（逐表 remaining=0）

```
users|0
organizations|0
sessions|0
session_participants|0
session_class_groups|0
session_bridge_invites|0
session_teacher_whispers|0
session_events|0
lessons|0
courses|0
audit_logs|0
```

## 結論

M8.5-C 已部署 Mac Mini 生產環境，三層驗證通過：容器 healthy／worker RestartCount=0／livekit 無異常錯誤；migration 0034 與 RLS／權限／唯一索引／函式完整；功能與安全煙測 20/20 PASS，暫存資料全數清理為 0。
