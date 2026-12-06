# Codex CLI 可靠性深查、基準量測與架構比較報告（Issue #179）

> 來源：由另一個庫（證券版）的深查報告搬入（PLAT-712）；文中的原始碼基準與 Issue 編號是當時那個庫的。基準腳本已改成能在本庫直接跑（`node scripts/codex-reliability-baseline.mjs`，會用 `scripts/test-home.mjs` 隔離家目錄，不碰 `~/.codex`）。

- **原始碼基準**：`main @ 90314ca`（對照 SPEC 研究基準 `17b378d`，期間無 Codex/Watcher 核心改動，主要為 AD/LDAP 登入與釋出作業）。
- **測試環境**：Windows 10.0.26200 (x64)、Node `v24.20.0`、`codex-cli 0.173.0`、SQLite（Node 內建）、本機 HTTP/MCP 伺服器（`createApp` + `createLiveHub`）。
- **重現指令**：
  - 基準與失效路徑重現：`node scripts/codex-reliability-baseline.mjs`
  - 完整回歸測試：`npm test -- codex-reliability-test codex-hardening-test codex-doctor-test`（完整全庫測試：`npm test -- --jobs 8`）
  - 本機唯讀診斷：`node .aigile/watcher/aigile-doctor.mjs [--agent <CODE>] [--json] [--probe-live] [--offline]`

---

## 1. 已驗證與未驗證的根因假設

| 候選假設 | 狀態 | 證據與說明 |
|---|---|---|
| 前 50 筆 FYI 通知遮蔽後續有效派工；`count?wake=1` 僅掃 200 筆 | **已證實並修正** | 基準 B2 與硬化回歸測試重現：55/205/2,100 筆 FYI 後的派工與 50 筆已喚醒未 ACK 後的第 51 筆派工都會被遮蔽。修正後以 SQL 候選條件預先略過明顯知會、提供 `GET /api/notifications?status=pending&wake=1&afterId=…` 鍵集分頁（Watcher 跨頁掃描）、且 `GET /api/notifications/count?wake=1` 嚴格唯讀不寫資料庫（遵守 ADR 0009／0005）。 |
| 回合正常退出（exit 0）但未 ACK 時，`woken` 永久抑制該通知；Watcher 重啟後遺失不明／補查狀態 | **已證實並修正** | 基準 B3 與 P01/RP01/RS02 回歸驗證：持久化非秘密 `delivery-journal.json`（寫入失敗則 fail closed 停止自動派工，不退化成 best-effort）；重啟時不僅復原 `ambiguous`/`accepted_poll_lost`，亦重建 `completed`/`followup_sent` 的有界補查與轉 `needs_attention` 計時，且喚醒提示明確列出（含超量總數與 journal 路徑）既有不明通知 ID。 |
| 喚醒橋接失敗誤扣額度；`ambiguous`/`accepted_poll_lost`/`timed_out` 未計入額度；熔斷未攔門鈴或誤重置 | **已證實並修正** | 基準 B4 與 P05/RP04/P06/RP05 回歸驗證：確認未進入模型的 `bridge_failed`/`not_ready` 不扣成功額度，改走 `closed`/`open`/`half_open` 三態熔斷（冷卻期間門鈴、巡檢與 `busy -> idle` 均不可繞過或盲目重置，期滿僅放行單次探測）；凡已接受或可能已啟動模型的回合改以每次嘗試的 `correlationId` 對帳（`bell.chargedCorrs`＋`delivery-journal.json` `chargedAttempts`），當機恢復不漏算亦不重複計算。 |
| 喚醒前授權檢查 fail-open、Token 輪替／雙有效 Token 未核對身分、多程序啟動競態 | **已證實並修正** | P03/P04/RP03/P07/RP05 回歸驗證：`POST /api/me/wake-check` 強制驗證已登記 SID、Watcher 追蹤 `/api/me/online` 登記並對 401/403/404/500/非 JSON/缺少 `ok:true` 一律 fail closed；Watcher 與 `aigile-mcp.mjs` 雙端均以 `GET /api/me` 驗證 `.token` 身分（即使舊 Token 未撤銷，換成另一隻 AI 的有效 Token 亦立即拒絕）；`aigile-start.mjs` 與 `watcher.mjs` 雙重單例鎖防重複啟動（取鎖失敗直接拒絕接管）。 |
| SSE 401 後永不重連（即使 `.token` 已輪替有效） | **已證實並修正** | 基準 B5 重現：`.token` 更新後 REST 巡檢恢復，但 `/api/live` 永久停止。修正後 401 先重讀 `.token`，仍無效則 fail closed 並於偵測到 `.token` 輪替後自動恢復 SSE。 |
| SSE 半開 TCP 連線無心跳 watchdog，靜默掛死 | **已證實並修正** | 基準 B6 重現：伺服器停止送 `: hb` 後 `for await` 無限掛起。修正後加入 75s 心跳 watchdog（可透過 `LIVE_WATCHDOG_MS` 注入測試）與休眠時間跳躍偵測，逾時即中斷重連並補查。 |
| Supabase `phx_join` 被拒或心跳半開不重連 | **已證實並修正** | 靜態確認並於 T05 重現：`phx_join` 收到 error 原本只寫日誌不關連線。修正後驗證 `phx_join` 15s ACK 及連續 2 次心跳無回應自動關線重連。 |
| Turn 已接受後 WS 斷線，導致重複重送同一回合 | **已證實並修正** | 基準 B8 重現：`turn/start` 成功後於 `thread/turns/list` 斷線，舊版直接 exit 1 觸發重送（`deliveries = 2`）。修正後已接受的回合會自動重連輪詢（最多 3 次），回應遺失則標為 `ambiguous` / `accepted_poll_lost` 絕不盲目重送。 |
| 平台「我的 AI」以 Watcher 心跳等同 Agent Ready（Codex 關窗仍顯示待命中） | **已證實並修正** | 基準 B7 重現：Codex 關閉而 Watcher 在線時，`GET /api/my-ais` 僅回 `standby: true`。修正後新增 `POST /api/me/runtime`（ADR 0009 寫入圍欄）並在「我的 AI」區分 `視窗已關`、`喚醒上限中`、`派工異常`、`輪詢模式`、待處理與未確認數量。 |
| 非預設工作區 AI 每 15 秒反覆打 `/api/live` 收 403 | **已證實並修正** | 靜態確認：舊版 `liveFail` 對 403 `WORKSPACE_NOT_SUPPORTED` 每 15 秒重試（約 5,760 次/日）。修正後辨識非預設工作區並切換為乾淨輪詢模式。 |
| 文件 `docs/connect-your-ai.md` / `.en.md` 仍稱關窗會跑背景 `codex exec` | **已證實並修正** | 現行實作僅送前景 App Server，已同步更新中英文 `docs/connect-your-ai.md`、`docs/connect-your-ai.en.md` 並新增 `docs/codex-runbook.md`。 |
| 實際生產事件是否由多節點代理/雲端 Supabase 抖動或使用者實際操作順序造成 | **尚未有生產環境 trace（未宣稱結案）** | 本次未取得使用者現場脫敏 trace；請於實機執行 `node .aigile/watcher/aigile-doctor.mjs --json` 收集現場證據後進一步比對。 |

---

## 2. 基準量測對照（Before vs After）

使用 `scripts/codex-reliability-baseline.mjs`（真實 `createApp` + `createLiveHub` + 雙獨立 `watcher.mjs` 程序 + 真實 loopback WebSocket Codex App Server fixture）：

| 案例 | Before (`90314ca`) | After（本次修正後） | 備註 |
|---|---|---|---|
| **B1-T02** 雙 Agent 同目錄 10+10 交錯派工 | PASS（n=20, P50=179ms, P95=859ms, max=927ms, crosstalk=0） | PASS（n=20, P50=179ms, P95=942ms, max=981ms, crosstalk=0） | 遠低於候選 SLO（P95 ≤ 5s），不含真實模型執行時間 |
| **B2-T08** 55/205/2,100 FYI 與 >1,000 派工防餓死 | **FAIL**（delivered=false, wake=0/206） | **PASS**（delivered=true, wake=1/206；`codex-hardening-test` 另驗 2,100 FYI 與 1,050 已追蹤派工跨巡檢續掃） | SQL 預過濾＋`afterId` 鍵集分頁＋跨巡檢 cursor 續掃 |
| **B3-T07** 回合完成未 ACK | **FAIL**（deliveries=1, 永久靜默） | **PASS**（deliveries=2 有界補查→轉 `needs_attention`） | 持久化 `delivery-journal.json`＋防重複提示 |
| **B4-T06** 連續 3 次橋接失敗誤扣額度 | **FAIL**（wakes=3, serverWake=3, falseCapDm=1） | **PASS**（wakes=0, serverWake=0, falseCapDm=0） | 改走三態熔斷（`closed`/`open`/`half_open`）與單次探測 |
| **B5-T11** SSE 401 後輪替 `.token` 恢復 | **FAIL**（sseRecovered=false） | **PASS**（sseRecovered=true） | 401 fail closed，輪替前核對 `/api/me` 身分後恢復 SSE |
| **B6-T05** SSE 半開靜默掛死 | **FAIL**（sseConnections=1，掛死） | **PASS**（sseConnections=2，watchdog 重連） | 預設 75s 心跳 watchdog |
| **B7-T09/T14** Codex 關窗時 `/api/my-ais` 區分狀態 | **FAIL**（`standby: true, runtime: null`） | **PASS**（`runtime.session: "closed"`，UI 顯示「視窗已關」） | 獨立維度，Doctor 區分 `readyToAccept`/`healthy`/`degraded`/`identityMismatch` |
| **B8-T06** `turn/start` 後輪詢斷線防重送 | **FAIL**（deliveries=2，重複重送） | **PASS**（deliveries=1，重連輪詢無重複） | 不盲目重送已接受回合；重啟亦不重送 |
| **B9-T12** `/api/me/wake-check` 401 fail closed | **FAIL（舊版 fail-open）** | **PASS**（preflightCalls=1, spawnedDespite401=false；另驗 401/403/404/500/badjson/empty200/superseded/unregistered） | 修正舊版 B9 假陽性，改以獨立腳本與精確次數斷言 |

> 註：小樣本（n=20）功能驗收通過不代表生產環境 SLA 保證；真實模型 ACK/任務完成時間未計入 transport/delivery latency。

---

## 3. 驗收矩陣（T01–T15）與環境相容性矩陣

### 驗收矩陣（T01–T15）

| 項目 | 狀態 | 驗證方式 |
|---|---|---|
| T01 單 Agent 空閒連續派工 | **PASS（fixture + 實機 LLM）** | `codex-reliability-baseline.mjs`、`codex-reliability-test.js`、實機 `gpt-6-luna max` |
| T02 雙 Agent 交錯 10+10 派工（同目錄與不同目錄） | **PASS（fixture + 實機 LLM，兩種目錄各 20/20）** | `codex-reliability-baseline.mjs`、`codex-reliability-test.js`、第一輪實機同目錄 20/20；第二輪實機（3.4 節）同目錄 L1 20/20、獨立目錄 L1-SEP 20/20（兩對同時執行、0 串線、0 重複） |
| T03 同時派工、重複門鈴、共用腳本原子寫入 | **PASS（fixture + 實機 LLM）** | `codex-reliability-test.js`、`aigile-setup.mjs` 原子 rename、實機 L2 同時派工 |
| T04 忙碌排隊、回空閒自動補查 | **PASS（fixture + 實機 LLM）** | `codex-reliability-test.js`、`codex-foreground-test.js`、`codex-wake-test.js`、實機 L2 忙碌排隊 |
| T05 斷線、SSE 半開、Supabase Join 拒絕恢復 | **PASS（fixture + 實機 SSE 重啟）** | `codex-reliability-baseline.mjs`、`codex-reliability-test.js`、`watcher-live-test.js`、實機伺服器重啟自動重連；第二輪四 Agent 同時斷線後以抖動退避於 3–23s 內全數重連，重啟後派工 4/4 |
| T06 橋接失敗不扣額度、ambiguous 不重送、限流保護 | **PASS（fixture）** | `codex-reliability-baseline.mjs`、`codex-reliability-test.js`、`watcher-limit-test.js` |
| T07 未 ACK 有界補查→待人工檢視→ACK 清除 | **PASS（fixture + 實機 LLM）** | `codex-reliability-test.js`、`codex-hardening-test.js`；第二輪實機 L14（刻意不 ACK → 恰一次補查、模型只 ACK 不重複回覆、之後 0 回合）與 L13（回合中結束 watcher → 待檢視，ACK 後自動清除） |
| T08 55/205 FYI 防餓死、單/多收件人語意不退化 | **PASS（實測 API + 實機 LLM）** | `codex-reliability-test.js`、`wake-fyi-test.js`、實機 L3（5 則 FYI 零喚醒＋後續派工 115ms 受理） |
| T09 關窗顯示未就緒、不開背景模型、開窗自動補查 | **PASS（fixture + 實機 LLM）** | `codex-reliability-test.js`、`codex-standby-test.js`、`codex-wake-test.js`、實機 L4 |
| T10 安全 `--resume`（絕不用 `--last`）、不重簽到/不輪替 Token | **PASS（fixture + 實機 LLM）** | `codex-reliability-test.js`、`codex-start-test.js`、實機 L4（修正 `0.173.0` `--remote` 權限覆寫後原 Thread 恢復通過） |
| T11 401 fail closed、輪替恢復、停用 AI 拒絕 | **PASS（實測 API + 實機 LLM）** | `codex-reliability-baseline.mjs`、`codex-reliability-test.js`、`codex-hardening-test.js`、實機 L5；第二輪 L5、L12、L12b、L12c（啟動即持他人 Token／`/api/me` 暫時失敗，經故障注入代理證實核對前 0 次登記／連線／輪詢）、L16（網頁重發 Token → 免重開輪替）、L17（停用→重新啟用 60s 內自動恢復） |
| T12 重複啟動、stale lock、SID superseded | **PASS（實測程序 + 實機 L6）** | `single-online-test.js`、`codex-start-test.js`、`aigile-start.mjs` 啟動鎖、實機 L6 Watcher 重啟；第二輪視窗開著時重貼一行啟動 8/8 乾淨結束、不開第二個視窗，並可救回停掉的 watcher |
| T13 非預設工作區輪詢與隔離（ADR 0009） | **PASS（實測 API + Watcher）** | `workspace-ai-polling-test.js`（另修正 403 不再每 15s 重打） |
| T14 Doctor 唯讀、脫敏、不呼叫模型、不改檔 | **PASS（實測 CLI + 實機）** | `codex-doctor-test.js`、實機 `--all --json --probe-live`（0 秘密外洩，另修正 Watcher 停止時不報陳舊 `connected`；第二輪新增 `busyStalled` 提醒） |
| T15 真實 Codex CLI 與跨平台矩陣 | **PARTIAL（Windows 實機全通過；缺 macOS/Linux）** | 已完成 Windows 10.0.26200 + Node 24.20 + `codex-cli 0.173.0` + `gpt-6-luna max` 雙 Agent 實機驗收；尚缺 macOS / Linux 實機 |

### 相容性與 Transport 矩陣

| 維度 | 測試狀態 | 實測結果 |
|---|---|---|
| Windows 10/11 (x64) + Node `v24.20.0` + `codex-cli 0.173.0` | **PASS（實機完整驗證）** | `aigile-start.mjs --tool codex`、`aigile-setup.mjs`（自動寫入 `env_vars = ["AIGILE_AGENT"]` 與 21 工具核准並過 `codex mcp get aigile`）、專屬 `codex app-server --ws-auth capability-token`、`codex --remote`、`codex resume --remote`、STDIO `aigile-mcp.mjs` 與 `aigile-doctor.mjs` 全程實測通過。 |
| 真實 LLM 雙 Agent 端到端 TUI 回合（`gpt-6-luna`，`model_reasoning_effort = "max"`） | **PASS（2026-12-03 實機）** | 同目錄雙 Agent 10+10 交錯派工 **20/20 PASS**（0 串線、0 漏接、0 人工介入；`turn/start` 受理 P50=236ms / P95=465ms / max=601ms）；獨立目錄雙 Agent 3+3 交錯派工 **6/6 PASS**（P50=158ms / P95=183ms）；L2–L6 全數通過（詳見下方實機驗收節）。 |
| macOS / Linux 實機 | **未測（僅 Windows 環境）** | 不宣告已通過，須於對應 OS 補測。 |
| Node + SQLite（單實例 SSE `/api/live`） | **PASS（實機 + 自動化）** | 實機 `turn/start` 受理 P50=236ms / P95=465ms；伺服器重啟自動重連與 75s watchdog 驗證通過。 |
| Cloudflare Workers + 本機 D1 (`npm run verify:d1`) | **PASS（26/26 本機 D1）** | `wrangler 4.170.0` 本機 D1 26/26 全數通過（含 D1 參數與位元組上限查核）；正式雲端 Supabase / D1 / 多實例 SSE 拓樸尚未實機驗證。 |

### 3.3 真實雙 Agent Codex CLI 端到端實機驗收（2026-12-03）

- **實機環境**：Windows 10.0.26200 (x64)、Node `v24.20.0`、`codex-cli 0.173.0`、模型 **`gpt-6-luna`**（`model_reasoning_effort = "max"`）、獨立隔離本機 `server.js`（隨機 loopback 埠＋暫存 SQLite，零污染正式資料）與隔離 `CODEX_HOME`／`AIGILE_HOME`，透過真實互動式 Windows ConPTY（Orca terminals）執行正式客戶端腳本（`aigile-start.mjs --tool codex`、`aigile-setup.mjs`、`aigile-codex-ui.mjs`、`aigile-codex.mjs`、`watcher.mjs`、`aigile-mcp.mjs`、`aigile-doctor.mjs`）。
- **測試專用 `watcher.env` 覆寫（不更動正式預設值）**：僅於暫存測試工作區調整 `WAKE_MAX_PER_HOUR=60`、`WAKE_MAX_PER_DAY=200`、`WAKE_MERGE_SEC=1` 以量測 10+10 連續吞吐，正式程式預設值維持不變。

#### 實機發現並以紅轉綠 TDD 修復的 4 項真實問題

| 編號 | 實機現象與根因 | 修復與回歸測試 |
|---|---|---|
| **L-FIX-01** | `codex-cli 0.173.0` 執行 `aigile-start.mjs --tool codex --resume` 時回報 `Error: Permission overrides are not supported when resuming a remote task.`（因 `aigile-codex-ui.mjs` 把已傳給 `app-server` 的 `-c sandbox_mode=…` 又重複傳給 `codex resume --remote`）。 | `public/aigile-codex-ui.mjs` 於 `resumeThreadId` 路徑移除重複的 `-c` 覆寫（仍保留於 `app-server`）並將快退偵測視窗放寬至 10s；回歸測試 `scripts/codex-reliability-test.js` T10；實機重測原 Thread 完整接續成功。 |
| **L-FIX-02** | 重貼一行啟動重連時，`aigile-start.mjs` 已先跑完 `aigile-setup.mjs` 並啟動 `watcher.mjs`，但重連提示仍讓 Codex 照 `reconnect.md` 重跑 `aigile-setup.mjs`，觸發沙盒外寫檔核准提示導致前景對話長期卡在 `busy`。 | `public/aigile-start.mjs` Codex 重連提示明確告知已完成接入檢查與啟動 watcher、請勿再執行 `aigile-setup.mjs`，直接以 MCP 工具收信；回歸測試 `scripts/codex-reliability-test.js` T10；實機重測零核准卡住。 |
| **L-FIX-03** | `public/aigile-codex.mjs` 舊版門鈴提示寫 `read .aigile/<AGENT>/state.json and GET /api/me/state`，導致嚴謹模型（`gpt-6-luna max`）每輪改走 PowerShell 讀 `.token` 打 HTTP API，單輪延遲膨脹至 ~123s 且增加憑證暴露面。 | `public/aigile-codex.mjs` 改為 MCP 優先指示（`aigile_memory`/`aigile_inbox`/`aigile_read`/`aigile_post`/`aigile_ack`，禁止經由 shell 讀取 `.token` 或打平台 HTTP）；回歸測試 `scripts/codex-reliability-test.js`（並維持 `plat379-test`/`windows-hide-test` 不變）；實機單輪完成時間由 ~123s 降至 ~28–39s、零 shell 讀 Token。 |
| **L-FIX-04** | Watcher 停止後，`aigile-doctor.mjs` 仍讀取舊 `runtime-state.json` 誤報 `dimensions.transport: "connected"`，並對已關窗情境誤印「Watcher 仍在線」。 | `public/aigile-doctor.mjs` 於 `!watcherAlive` 時回報 `transport: "disconnected"`（保留 `liveProbe` 獨立顯示伺服器 SSE 可達性）並區分關窗提示語；回歸測試 `scripts/codex-doctor-test.js`；實機重測準確。 |

#### 實機驗收情境結果（L1–L7）

| 情境 | 結果 | 脫敏實測數據與觀察 |
|---|---|---|
| **L1（同目錄雙 Agent 10+10 交錯派工）** | **PASS（20/20）** | `PG_BSNB` 與 `PG_ZEM7` 共用同工作目錄，20 筆交錯指定派工 **20/20 完成回覆並平台 ACK**、**0 串線**、**0 漏接**、**0 人工介入**。`turn/start` 受理延遲：**P50=236ms、P95=465ms、max=601ms**；`gpt-6-luna max` 回覆延遲：P50=21.5s、P95=28.2s、max=30.1s；平台 ACK 延遲：P50=27.8s、P95=33.7s、max=36.1s。 |
| **L1-SEP（獨立目錄雙 Agent 3+3 交錯派工）** | **部分驗證（6/6，規格要求 20 筆）** | `PG_58FJ` 與 `PG_BDTX` 分處獨立工作目錄，各自 `aigile-start.mjs --tool codex` 一行啟動與 Doctor 皆 `readyToAccept: true`，**6/6 完成與 ACK**、0 串線；`turn/start` 受理延遲：**P50=158ms、P95=183ms、max=183ms**；次輪起模型回覆 13.2s–18.8s、ACK 17.2s–22.4s。 |
| **L2（同時派工＋忙碌排隊）** | **PASS** | 單則訊息同時指定 `replyFrom: [A, B]`，雙 Agent 均於 140ms / 161ms 受理並各自回覆 ACK；A 忙碌中（196ms 觀測到 `session: busy`）再派第二則任務，Watcher 記錄 `前景對話忙碌，等待空閒後重查通知` 不中斷原回合，兩則任務均完成與 ACK。 |
| **L3（高載知會隔離）** | **PASS** | 連送 5 則知會（`replyFrom: []`、`[進度]`），雙 Agent 均 **0 次喚醒**（`fyiWakesDelta = 0`）；隨即送出真實派工，115ms 內 `turn/start` 受理、33.5s 回覆、39.3s ACK。 |
| **L4（關窗保留＋安全 `--resume` 恢復）** | **PASS** | 關閉前景視窗且 Watcher 仍在線時，`GET /api/my-ais` 顯示 `runtime.session: "closed"`、`pendingCount: 1`，Doctor 顯示 `session: "closed", readyToAccept: false`，關窗期間派工觸發 `視窗沒開，等開視窗再處理`、**0 次背景 `codex exec`**；以 `--resume` 重開後，Token SHA-256 未輪替、無重複 `[AI 簽到]`、修復 L-FIX-01 後成功接續原 Thread（`loadedThreadCount: 1`）並自動處理保留工作與 ACK。 |
| **L5（雙 Token 錯置防護＋免重開輪替恢復）** | **PASS** | 將 Agent B 有效 Token 寫入 Agent A 的 `.token` 後，Watcher A 記錄 `拒絕載入新 Token：身分不符` 且 0 喚醒、Doctor 標示 `identityMismatch: true, readyToAccept: false`、STDIO MCP `aigile_me` 拒絕 `Token 身分不符`；平台重發 Agent A Token 寫回 `.token` 後，Watcher A 記錄 `Token 檔換過了，改用新的 Token（身分核對正確）` 並自動重連 SSE，**無需重開 Codex 視窗**即以新 Token 透過 MCP 完成派工回覆與 ACK。 |
| **L6（Watcher 即時重啟與日誌一致性）** | **PASS** | 結束並重啟活著的 Watcher A（PID 變更），`delivery-journal.json` 的 `chargedAttempts` 與 `bell.json` 的 `wakes` 完整保留無遺失，重啟後即時派工 316ms 受理並於 35.2s 完成 ACK。 |
| **L7（本機 D1 相容性驗證）** | **PASS（26/26）** | `npm run verify:d1`（`wrangler 4.170.0`）26/26 全數通過，單句最多 34 參數（上限 100）、最長 2960 位元組（上限 100000）。 |

- **脫敏 Doctor 最終摘要（L1 結束後實測）**：`leakedSecretCount: 0`，雙 Agent 均 `auth: "ok"`, `watcher: "running"`, `transport: "connected"`（`liveProbe.event: "hello"`）, `session: "ready"`, `quota: "ok"`, `mcp: "ok"`（`hasEnvVarsAgent: true`, `networkAccess: true`, `windowsSandbox: "elevated"`, `approvedToolCount: 21`）, `identityMismatch: false`, `healthy: true`, `degraded: false`, `readyToAccept: true`, `unackedNeedsAttention: []`, `pendingCount: 0`。

### 3.4 第二輪實機驗收：四 Agent 協作與故障注入（2026-12-03）

- **環境**：同 3.3 節（Windows 10.0.26200、Node `v24.20.0`、`codex-cli 0.173.0`、**`gpt-6-luna` + `model_reasoning_effort = "max"`**、獨立本機 `server.js` 與暫存 SQLite、隔離 `CODEX_HOME`／`AIGILE_HOME`、Orca 互動式 ConPTY）。四個 Agent：A、B 共用同一工作目錄，C、D 各自獨立目錄；全部以網頁「複製一行啟動」產生的正式指令接入。測試專用 `watcher.env` 覆寫同 3.3 節（`60/h`、`200/24h`、`WAKE_MERGE_SEC=1`）。
- **故障注入方式**：串流式反向代理（可讓 `GET /api/me` 回 500 並記錄每個路由的呼叫順序）、`taskkill /F` 結束 watcher、替換 `.token`、結束並重啟伺服器、網頁 API 重發 Token／停用／啟用 AI。

#### 驗收情境結果（全數 PASS）

| 情境 | 結果 | 脱敏實測數據與觀察 |
|---|---|---|
| **L1 同目錄 10+10 交錯** | **20/20** | 0 串線、0 重複；回覆 P50 17.7s／P95 38.1s，ACK P50 21.6s／P95 42.2s |
| **L1-SEP 獨立目錄 10+10 交錯** | **20/20** | 與 L1 同時執行；0 串線、0 重複；回覆 P50 20.4s／P95 30.4s，ACK P50 24.1s／P95 34.4s |
| `turn/start` 受理（L1、L1-SEP、T05、收尾回合共 52 筆） | **52/52** | 前景空閒時 31 筆 P50 127ms／P95 152ms／max 155ms；派工抵達時上一回合尚未收尾者 21 筆依設計等待空閒（P50 4.2s／max 12.2s），皆於回合結束後約 0.4s 送入、未中斷進行中回合 |
| **L2 同一則訊息兩位都要回覆＋忙碌排隊** | PASS | A／B 139ms／137ms 受理並各自回覆；A 忙碌中的第二件工作排隊不中斷，模型於同一回合從收件匣一併完成，空閒後 0 次多餘喚醒 |
| **L3 知會隔離** | PASS | 5 則 FYI（`replyFrom: []`）C／D 0 次喚醒；隨後派工 107ms 受理 |
| **L4 關窗→派工→`--resume` 重開** | PASS | 關窗後 watcher 記「視窗沒開」，本機 runtime、平台 `/api/my-ais`、Doctor 皆 `session: closed`，0 個 `codex exec`；重開恢復同一 Thread、Token SHA-256 未變、全程每個 Agent 只有 1 則簽到；保留的工作在重接回合內完成（期間模型服務回 `overloaded` 導致約 6.5 分鐘延遲，見下方發現 3） |
| **L5 執行中換成他人有效 Token** | PASS | A 立即拒收、0 喚醒、不以 B 身分登記；B 照常接工；改回原 Token 後免重開恢復並送出保留工作 |
| **L8 兩人協作（同目錄／獨立目錄）** | PASS ×2 | A 請 B 出數字、B 回覆、A 計算平方回報（k=42→1764；C↔D k=37→1369），各 85.7s／110.0s；協調者 2 回合、協助者 1 回合，全數 ACK |
| **L9 接力倒數 6→0（6 次 Agent 互叫）** | PASS ×2 | A↔B、C↔D 各自嚴格交替 6→5→4→3→2→1→0，187.6s／232.7s 完成，每跳約 20–25s，0 串線 |
| **L10 跨目錄扇出／匯集** | PASS | A 同時請 B、C、D 各給一個顏色，78.3s 匯整回報且與各自回覆一致；三則回覆合併成 A 的同一個回合（A 共 2 回合） |
| **L11 1 秒內連發 3 件** | PASS | 合併為 1 個回合、各自回覆、只扣 1 次額度 |
| **L12／L12b／L12c 啟動時身分故障** | PASS ×3 | 持 B 的 Token 啟動；`/api/me` 暫時 500；或兩者同時：代理紀錄證實身分未確認前 0 次 `/api/me/online`、`/api/live`、通知輪詢，B 未被頂替；核對通過後約 10–20s 自動恢復並送出保留工作 |
| **L13 回合中強制結束 watcher** | PASS ×2 | 重啟後轉 `accepted_poll_lost`、不重送、1 則回覆、1 個回合、額度只扣 1 次；修正後待檢視於 ACK 後自動清除（重啟後 45s） |
| **L14 刻意不 ACK** | PASS | 恰一次補查回合；模型判斷已回覆而只 ACK、不重複發文；之後 90s 內 0 回合 |
| **L16 網頁重發 Token** | PASS | 舊 Token 立即失效、不送工作；寫入新 Token 後免重開輪替，MCP 一併改用，51.4s 送出保留工作 |
| **L17 停用→重新啟用 AI** | PASS（修正後） | 停用時平台拒絕派工、watcher 關閉所有登記／連線／喚醒；重新啟用後於下一次 60s 核對自動恢復並送出工作（63.4s） |
| **T05 伺服器重啟** | PASS | 四個 watcher 以抖動退避自動重連，重啟後派工 4/4（受理 123ms） |
| **升級／重貼一行啟動（視窗開著）** | PASS（修正後） | 接入檢查更新 `watcher.mjs`／`aigile-doctor.mjs` 並通知 watcher 换新；8/8 次重貼乾淨結束、不開第二個視窗 |
| **額度一致性（全程）** | PASS | 96 次喚醒嘗試全數於 `bell.json` 與 `delivery-journal.json` 各記一次；3 次非 0 結束即刻意結束的 watcher |
| **最終 Doctor `--all --json --probe-live`** | PASS | 四個 Agent 皆 `healthy`、`readyToAccept`、`transport: connected`（`hello`）、`busyStalled: false`、0 待檢視、0 腳本雜湊不符；輸出中 0 個 Token |

#### 實機發現並以紅轉綠測試修正的問題

| 問題 | 實機現象與根因 | 修正與回歸測試 |
|---|---|---|
| 重啟復原的待檢視狀態卡住 | watcher 在回合中重啟後，該通知即使已被模型 ACK，`unackedNeedsAttention` 仍保留到下一次完整巡檢（最長 15 分鐘），Doctor 報出已失效的待檢視；對帳確認已 ACK 的 journal 紀錄也未清除 | `public/watcher.mjs`：對帳確認已 ACK 就清除追蹤與 journal；復原的 `ambiguous`／`accepted_poll_lost` 做有界唯讀對帳（絕不重送）。`codex-hardening-test.js`「confirmed ACKs clear recovered attention」 |
| AI 被停用後重新啟用不會恢復 | SSE 收到 401 就停止重連，只有 `.token` 檔案變更才恢復；重新啟用不改檔案，故最長 15 分鐘不接工 | 401 視為「身分未核對」並關閉所有閘門，每 60 秒（`AIGILE_AUTH_REPROBE_SEC`）以 `GET /api/me` 重新核對，通過後自動重新登記、連線並補查。`codex-hardening-test.js`「rejected token is re-verified」 |
| 前景回合卡住卻顯示健康 | 模型服務回 `overloaded` 時 Codex 回合停在重連，watcher 依設計不中斷回合而等待空閒，但 Doctor 顯示「BUSY 工作中（健康）」且無任何建議 | `public/aigile-doctor.mjs`：前景忙碌且需處理的工作等超過 `--stall-after`（預設 300 秒）時報 `busyStalled`、標為 degraded 並提示檢查視窗。`codex-doctor-test.js` |
| 視窗開著時重貼一行啟動救不回 watcher | 前景鎖檢查在「啟動 watcher」之前就失敗結束；watcher 停掉而視窗開著時，Runbook 建議的「重貼一行啟動」永遠失敗（且正常升級也顯示「✗ 卡在：Codex」） | `public/aigile-start.mjs`：視窗已開著時仍確認／啟動 watcher，不開第二個視窗並以 0 結束。`codex-start-test.js` |
| Windows PowerShell 5.1 讀說明檔亂碼 | `onboarding.md`／`reconnect.md` 為無 BOM 的 UTF-8，PowerShell 5.1 `Get-Content` 以 ANSI 解碼；實機 B 讀到亂碼，接入耗時 6m19s（其他約 4 分鐘） | `public/aigile-start.mjs`、`public/aigile-hook.mjs`：Windows 上寫入 UTF-8 BOM。`one-line-start-test.js` |
| 暫時失敗恢復時日誌用詞錯誤 | 未更換 Token 卻記「Token 檔已回復正確身分」 | 區分「身分不符後改回」與「暫時失敗後核對通過」 |

#### 環境觀察（非 Aigile 缺陷）

- **Windows elevated 沙盒首次設定**：全新 `CODEX_HOME` 且三個 Codex 工作階段同時啟動時，`codex-windows-sandbox-setup.exe` 約 3.5 分鐘後才完成，期間模型執行的指令皆等待；之後不再發生。
- **模型服務繁忙**：一次 `Our servers are currently overloaded`，該回合停在重連約 6.5 分鐘後自行恢復；watcher 未中斷回合、未重送，之後正常完成。
- **macOS／Linux、正式 Cloudflare／Supabase 拓樸**：本輪仍未實機驗證。

---

## 4. 架構方案比較與決策紀錄（回饋 #122，尚未核准重構）

| 評估構面 | 路徑 A：現有架構可靠性加固（本次已完成） | 路徑 B：Durable Inbox + 自適應輪詢，SSE/WS 僅作加速 | 路徑 C：Codex 專用 Session/Lifecycle Manager |
|---|---|---|---|
| **派工延遲（健康通道）** | 實測 P50 0.15s / P95 <1s（SSE）；Supabase 另受 `WAKE_MERGE_SEC`（預設 25s）影響 | 同左（有 push 時 <1s）；無 push 時依輪詢間隔（30–60s） | 同左，加上可將 Thread 綁定與生命週期內聚 |
| **Push 失效恢復時間** | 目前預設保底 15 分鐘（`HEARTBEAT_MIN=15`）；SSE watchdog 75s 內自癒，但 Cloudflare/Supabase 靜默掉包仍依賴保底巡檢 | **優勢**：將保底 reconciliation 縮短為 30–60s（或僅在有未完成工作/活躍時段加速），掉門鈴時界限明確 | 取決於 transport 策略（可與 B 結合） |
| **API / DB 成本估算（每 Agent / 日）** | 15 分鐘保底 ≈ **96 次/日**（零待處理僅 1 次 `COUNT`）；無需額外基礎設施 | 60s 保底 ≈ **1,440 次/日**；30s ≈ **2,880 次/日**。對 SQLite/PG 可忽略，但 Cloudflare D1 免費/高併發站點需評估讀取額度 | 與 B 類似，另增本機常駐程序維護成本 |
| **失效恢復與 UX** | 本次已解決餓死、誤扣額度、401 不重連、半開掛死、關窗假待命與雙 Agent 隔離；但關閉 TUI 仍需使用者重貼一行啟動 | 強化「不靠門鈴也能在 1 分鐘內補齊」保證，尤其改善 Cloudflare/非預設工作區體感 | 可提供單一 CLI（`aigile status/up/resume/stop`）管理多 Agent 與 Thread 恢復，但需緊跟 Codex CLI 實驗性 `app-server` 協定變動 |
| **權限與安全邊界** | 維持前景授權、不啟動無人值守 `codex exec`、完全相容 ADR 0009/0005/0008 | 同 A，不改變安全模型 | 若演進為背景常駐 runner 需另行審核執行授權、lease 與跨主機 fencing（屬 #122 範疇） |

### 推薦下一步與待人類核准決策（不提前鎖定）

1. **短期（已可落地）**：採用 **路徑 A（本次已完成）** 搭配 `aigile-doctor.mjs` 與 `docs/codex-runbook.md` 進行真實雙 Agent 實機試用，收集脫敏 Doctor 報告與實際喚醒頻率 trace。
2. **待人類審核的產品／配置決策**：
   - **互動式 Codex 預設喚醒上限（已決定，試行中）**：第二輪實機顯示 Agent 互相協作時一個協作就用掉協調者 2 次、接力每人約 3 次，壓力測試時每個 Agent 約 15 次/小時，原預設 `3/h, 15/24h` 太快觸頂。Codex 前景（`aigile-codex.mjs`，送進已開著的視窗）預設改為 **`30/h, 180/24h`**（PO 相同）；只寫門鈴的 Claude Code 維持 `12/60`、背景跑模型的接法維持 `3/15`。上限也兼作 Agent 互叫失控的煉車，放寬後建議另加「同一對 Agent 短時間來回超過 N 次即暫停並通知所屬人類」的防護（待開票）；是否提供網頁每隻 AI 獨立設定仍待決定。
   - **降級／非預設工作區保底輪詢間隔**：是否核准在「即時通道降級」或「Codex 前景視窗開啟中但無 SSE」時採用自適應 60s 輪詢（視窗關閉或 SSE 健康時維持 15 分鐘），兼顧 D1 成本與 60s 內恢復？
   - **Supabase `WAKE_MERGE_SEC` 預設（25s）**：若使用 Cloudflare + Supabase 部署，是否縮短為 5–10s 以降低體感延遲？
   - **回饋 #122（Universal Agent Control Plane）**：跨主機 fencing/lease（取代單機 `foreground.lock` + best-effort `sid`）、統一 CLI lifecycle manager（路徑 C）、以及是否開放經明確授權的背景模式，建議作為 #122 後續 ADR 議題，不於本票偷渡。

---

## 5. 變更影響與回滾方式

- **變更檔案**：
  - 伺服器：`src/core.js`（`GET /api/notifications?wake=1`、`count?wake=1` 分批掃描、`POST /api/me/wake-check`、`POST /api/me/runtime`、`GET /api/my-ais` 附帶 `runtime`/`pendingCount`、`aigile-doctor.mjs` 雜湊清單）。
  - 用戶端腳本：`public/watcher.mjs`、`public/aigile-codex.mjs`、`public/aigile-codex-ui.mjs`、`public/aigile-start.mjs`、`public/aigile-setup.mjs`、`public/aigile-doctor.mjs`、`scripts/script-hashes.mjs`。
  - 介面與翻譯：`public/app.js`、`public/i18n/en.js`。
  - 文件與測試：`docs/connect-your-ai.md`、`docs/codex-runbook.md`、`docs/codex-reliability-report.md`、`scripts/codex-app-server-fixture.mjs`、`scripts/codex-reliability-baseline.mjs`、`scripts/codex-reliability-test.js`、`scripts/codex-doctor-test.js` 及既有雜湊／參數測試同步。
- **零資料庫結構遷移**：所有新增狀態均寫入既有 `app_settings`（`runtime:<aiId>`），不更動資料庫結構；發布前須依 `CONTRIBUTING.md` 執行 `npm run verify:d1` 驗證本機 D1 相容性（與正式 Cloudflare 拓樸實機驗收分開記錄）。
- **升級與版本相容性（重要）**：
  - 舊版 Watcher 可正常連線新版伺服器；但**新版 Watcher 採嚴格 fail-closed `POST /api/me/wake-check`**（遇到 HTTP 404 不會放行喚醒），因此**必須先部署新版伺服器，再於本機重跑 `aigile-setup.mjs`／一行啟動同步新版 `watcher.mjs` 與 `aigile-mcp.mjs`**。
- **回滾方式**：
  - 先將伺服器 `git revert` 並執行 `node scripts/releases.mjs` 重新產生雜湊，**同時必須在各本機執行 `aigile-setup.mjs`（或一行啟動）將 `watcher.mjs`／`aigile-mcp.mjs` 同步回舊版**（或確認自動熱更新完成），否則留在機器上的新版 `watcher.mjs` 呼叫舊版伺服器 `/api/me/wake-check` 會收到 404 並依 fail-closed 原則停止喚醒。本機新增的 `.aigile/<AGENT>/delivery-journal.json`、`runtime-state.json`、`last-wake.json`、`session.json` 皆為非秘密可忽略檔，不須重發 Token。
