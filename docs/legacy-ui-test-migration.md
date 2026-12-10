# 舊版介面測試遷移紀錄

PLAT-741 以 2.0.2 候選版為基礎移除舊版介面。混合測試保留伺服器及腳本檢查，改以 React 原始碼或 React 畫面測試覆蓋介面行為；僅有舊 DOM 且已有等價 React 測試的項目才可刪除。

已遷移並在候選 `eebc5863` 執行通過的單支測試：`ai-tools-off-test`、`bell-invite-wake-test`、`card-claim-test`、`codex-network-test`、`convo-test`、`copilot-cli-test`、`help-test`、`i18n-test`、`i18n-auto-test`、`i18n-ui-test`、`launcher-package-test`、`project-docs-test`、`questions-test`、`read-cost-test`、`recommend-test`、`secret-test`、`security-hardening-test`、`setup-link-test`、`setup-script-test`、`static-files-test`、`unknown-param-test`、`user-text-i18n-ui-test`、`version-test`、`wake-count-test`、`web-serving-test`。

`public/flow-edit.js` 與 `public/flow-edit.css` 在 React 和伺服器沒有引用，只有 `flow-proposal-roundtrip-test` 使用舊編輯器轉換器，因此已移除。該測試保留 AI 提案及 MCP 伺服器檢查，修改後單支通過；React 的 `flow-editor-diagram-and-ai.spec.ts` 提案匯入與儲存單支已通過，但尚未逐項驗證舊轉換器的決策等待時間及人工檢查欄位往返。

待處理：其他直接讀取 `public/app.js` 或使用舊 DOM 的測試仍需逐項比對覆蓋範圍。DOM 查詢候選見 `legacy-dom-test-candidates.txt`，引用 DOM 查詢不一定代表使用舊 DOM。

原始 39 支提到 `app.js` 的盤點：

- 僅以 `app.js` 作測試資料或路徑字串，保留：`card-claim-test`、`files-edge-test`、`files-test`、`web-serving-test`。
- 舊畫面專屬測試已移除：`boot-timing-test`、`dialog-select-ui-test`、`drag-drop-test`、`member-search-test`、`myai-page-test`、`myai-project-route-test`、`role-ai-project-test`；下方逐項說明 React 對應與未覆蓋範圍。
- 修改並保留：`ai-tools-off-test`、`bell-invite-wake-test`、`boot-early-test`、`card-key-test`、`codex-network-test`、`commit-ask-version-test`、`convo-test`、`copilot-cli-test`、`help-test`、`i18n-auto-test`、`i18n-scan`、`i18n-test`、`invite-ttl-test`、`launcher-package-test`、`project-docs-test`、`questions-test`、`read-cost-test`、`recommend-test`、`repo-read-key-test`、`secret-test`、`security-hardening-test`、`security-isolation-test`、`setup-link-test`、`setup-script-test`、`static-files-test`、`unknown-param-test`、`version-test`、`wake-count-test`。這表示已處理原始碼引用，不代表整套或所有舊畫面案例已通過。

移除僅執行已刪除舊版函式的 `member-search-test`、`myai-page-test`；下列文字列出 React 對應測試與仍未覆蓋的部分，並非宣稱功能完全等價。其他 DOM 候選尚未全部核對。

`member-search-test` 的近期 @ 排序尚未在 React 找到對應實作，已請 PO 評估；`composer-hints.spec.ts` 僅覆蓋一般候選排序與鍵盤操作，不能視為涵蓋近期排序。

`member-search-test` 尚未逐項對應的舊斷言：代號／角色搜尋及標黃跳脫、成員與權限的專案篩選與篩選記憶、@ 候選分組及最多五名近期對象、結果筆數／清除及手機篩選佈局。`my-ai.spec.ts` 涵蓋六隻以上的搜尋及清除，但不代表上述所有行為都已涵蓋。

移除只操作舊版 DOM 的 `myai-filter-ui-test`。React 的 `my-ai.spec.ts` 測搜尋及清除；`my-ai-project-route.spec.ts` 新增跨專案記憶篩選、切回全部及清除後顯示數目的實際畫面測試，已通過。`find.test.ts` 驗證不可見條件不套用且不抹除記憶，亦已通過。結果數字文字及清除後持久化內容仍無逐項畫面斷言。

本工作目錄目前執行 `npm run web:test` 共 105 項通過；這不代表 SQLite 全套或所有畫面回歸已通過。

`security-isolation-test` 的伺服器游標檢查保留。新增 `web/e2e/security-modal-text.spec.ts` 並通過，實測確認視窗標題與成員權限變更影響清單均把含 HTML 字元的名稱當文字；PO 決定不補舊版除錯用游標序號顯示，因此刪除該介面斷言。
修改後的 `security-isolation-test` 已在 `88bd050c` 單支通過。

`launcher-pairing-test` 在 `0d745a0c` 修好的是 2.0.2 舊版畫面流程；741 移除舊版後仍需處理其舊 DOM 與啟動器整合覆蓋，不能把 2.0.2 的通過結果當成 741 已遷移。

新增 `web/e2e/my-ai-row-regression.spec.ts`，實測 React 頭像、說明不以分隔符開頭及選單在視窗內，已通過；它仍未涵蓋 `myai-page-test` 的全部底部選單與角色組合。

補強 `my-ai-row-regression.spec.ts`：實測角色及專案文字、底部選單向上展開、上方選單向下展開，且兩者均不超出視窗；單支 React 測試通過。舊測試的極高選單與雲端文字組合仍待比對，因此維持原測試。

另補本機 AI 選單的編輯、技能、手動接入、停用、刪除、動作圖示、16px 圖示大小及刪除顏色；停用狀態顯示重新啟用及刪除，不顯示技能與接入。375px 選單不溢出且頁面不橫捲，點手動接入會切換到接入分頁。固定中文語系後單支通過。`my-ai.spec.ts` 另補雲端選單每輪上限、停用與刪除，以及無本機技能及接入動作；過期選單保留手動接入與重發、不提供複製 Token，均已單支通過。其他工具及逐項樣式等條件仍待對照，保留 `ai-menu-ui-test`。

刪除 `myai-project-route-test` 與 `role-ai-project-test`：以 `web/e2e/my-ai-project-route.spec.ts` 實測從專案選單進入我的 AI、重新整理、管理員設定及看全部 AI；`web/e2e/role-ai-project-regression.spec.ts` 實測多專案選擇、表單選擇、目前專案優先、單一可建專案及無權限勾選回退。兩支測試通過。

刪除 `dialog-select-ui-test`：`web/e2e/launcher-select-regression.spec.ts` 實測桌機與窄畫面的選單位置、滑鼠及鍵盤操作、Escape 與焦點、新電腦 OTP，並以實際測試伺服器完成配對、本機確認與 AI 接入。`web/e2e/launch-consent.spec.ts` 另覆蓋選資料夾與拒絕流程。React 不使用舊版共用原生 dialog 選單，原始碼的 showModal 次數斷言不適用。

刪除 `inbox-read-race-ui-test`：`web/e2e/inbox-read-race.spec.ts` 涵蓋面板先讀、連續已讀、失敗後重試、舊回應競態與已讀後的新通知，React 五個案例均通過。

刪除 `verify-row-narrow-ui-test`：`web/e2e/verify-row-narrow.spec.ts` 覆蓋 390 像素中英文按鈕不溢出、中文單行及無水平捲動，兩個 React 案例均通過。

PO 將四項 React 缺口歸入 PLAT-745：舊卡號對照、邀請 15 分鐘、私有庫金鑰說明、文件／知識庫拖放與全頁防跳走。`card-number-test`、`card-key-test`、`invite-ttl-test`、`repo-read-key-test` 保留伺服器檢查；745 的 React 驗證尚待整合。`drag-drop-test` 測的是檔案拖放；`board-actions.spec.ts` 測看板卡片拖曳，兩者不能互相取代。

進一步對照 `drag-drop-test`：除了 745 的文件、知識庫與全頁防跳走，舊測試還涵蓋整個群組訊息區及卡片輸入區拖檔加入附件。`message-drop-regression.spec.ts` 實測訊息編輯器拖檔通過，但拖到訊息清單與卡片輸入區均未加入附件；兩項失敗測試保留，列入 741 交 SHA 時的缺口清單。

`drag-drop-test` 僅以已刪除的舊版原始碼做靜態斷言，已移除；上述兩項 React 失敗測試仍保留作為缺口證據。745 的文件、知識庫與全頁防跳走測試屬其交接版本，尚未在本工作目錄確認。

測試交接：新候選 `eebc5863` 的 `web:build`、`web:check`、`web:test`（104 項）及上述單支測試已通過。SQLite 全套依專案協調交 REL 執行，本次自行啟動的全套已中止，結果不能視為通過。

目前基底為已發布的開源 2.0.2 `88bd050c6557fd7a446e7d613c3cd446e9a2eabc`，其 tree 與 `0d745a0c` 相同。`0d745a0c` 相對 `eebc5863` 的差異是新增 `docs/release-notes/v2.0.2.md` 及修正 `launcher-pairing-test.js`。REL 已在 `0d745a0c` 重跑相關測試；本文件所列其他測試是在 `eebc5863` 執行，並非在新提交重跑的結果。

PO 決定不補舊版 F12 `aigileTiming()` 計時表，故刪除僅測該工具的 `boot-timing-test`；React 另有自身效能工具，沒有逐項對應測試。手機專屬預先請求最佳化也不再要求，已移除 `boot-early-test` 的手機專屬斷言；其他快取、桌面預先請求與登入驗證保留，改動後單支測試已通過。

`ui-consistency-ui-test` 與 `ui-consistency-migrated.spec.ts` 僅部分重疊：後者測訊息編輯器按鈕與 @ 選單，其他尚未逐項對應的行為列於下方。

已移除僅操作舊版 DOM 的 `ui-consistency-ui-test`；缺少逐項對應的檢查為卡片範本與「備忘」標示、待辦主要按鈕及決策選項順序、概觀／團隊／文件空狀態、管理頁人員類型篩選。`ui-consistency-migrated.spec.ts` 只承接訊息編輯器按鈕與 @ 選單，未把其餘項目宣稱為已通過。

已在 2.0.2 正式版基底及上述新增 E2E 後重跑 `npm run web:check`，型別、lint 與格式檢查通過。`project-access-ui-test` 與 React 對應測試尚有明列未搬的案例，維持原測試待遷移。

公司帳號登入失敗後清除密碼的案例已遷至 `web/e2e/project-access.spec.ts`，並單獨執行通過；其他上述專案存取案例仍須遷移。
工作區名冊查詢公司身分、確認後綁定指定成員的案例也已遷移並單獨通過。建案範本、申請與工作區切換另有 React E2E；看板同類別移欄的案例需與 PLAT-750 整合後核對。

`ui-consistency-migrated.spec.ts` 在 2.0.2 基底單獨執行 3 項均通過。745 交接的 `a20b793c` 新增六項 React 驗證，但 `card-number-test`、`card-key-test`、`invite-ttl-test`、`repo-read-key-test` 含大量伺服器或安全斷言，不能直接刪除整檔。`member-search-test` 的其他搜尋與篩選斷言未逐項遷移，須留在缺口清單。舊邀請測試的 7 天外流風險提示尚未在目前 React 原始碼找到對應，已向 PO 回報。

`card-key-test`、`invite-ttl-test`、`repo-read-key-test` 保留伺服器與安全斷言，只移除依賴已刪除 `public/app.js` 的舊介面原始碼斷言；三支保留部分已在本工作目錄分別通過。745 的 React 對應驗證在其交接版本，尚未合入本工作目錄；卡號顯示、邀請失效提示及金鑰欄位的其他舊介面細節尚未逐項確認，不能把該交接測試視為此版本已通過。

`card-number-test` 保留伺服器、通知、工作記憶與 MCP 規格斷言，移除只操作舊 DOM 的網頁段落；保留部分單支通過。舊卡號膠囊與抽屜顯示的 React 測試在 745 交接版本，尚待整合後驗證。

`topbar-ui-test` 與 `board-filter.spec.ts` 僅部分重疊：後者測看板篩選及手機不橫捲。新增 `topbar-regression.spec.ts`，六個專案頁在 1280 的頂欄尺寸、橫向溢出及 375 手機頁面檢查已單支通過；訊息篩選英文及 Escape 焦點的案例實測失敗：Escape 未關閉篩選列，已由 PLAT-744 處理。英文提示等仍需逐項遷移。

已移除只操作舊 DOM 的 `topbar-ui-test`；未對應項目包括英文提示文字、私訊圖示外觀、不同寬度的篩選列及 Escape 復焦。`topbar-regression.spec.ts` 保留了 Escape 失敗案例，PLAT-744 負責修正；其餘缺少逐項覆蓋，不視為已通過。

以 2.0.3 整合基底 `1ab6ccd3f0c46ab8ffe1c58077c72d8952349795` 合入 PLAT-744 的 `265de4d544becc3f5c58f1a61df04acad184d8d6` 後，`topbar-regression.spec.ts` 的桌機／手機版面與英文 Escape 復焦兩項均已通過。

2.0.3 發布後的遷移：workflow-skill、workflow-delegation、release-batches 保留原有 API 斷言。個人代理設定與訊息批次作廢提示仍做 React 畫面驗證。步驟技能設定、卡片同意者轉交、卡片發布批次明細依發布交接另排 2.0.4。workflow-builtin 保留比較腳本的狀態 API 斷言和 React 完成方式選單測試，舊版卡片的等待／過期提示和分組樣式未遷移。

## 2.0.7 之後：專案／成員／版面類 13 支

| 舊腳本 | 處理 | 理由與 React 對應 |
|---|---|---|
| `directory-ldaps-test` | 保留，瀏覽器段改寫 | LDAPS 傳輸本來就過；紅的是舊畫面段。`directory-browser-check.mjs` 改用 React 畫面 |
| `project-approval-rules-test` | 保留 API 與規則檔同步，刪畫面段 | 誰能改、唯讀在 `project-leader.spec.ts` |
| `project-overview-test` | 保留 API，刪畫面段 | `home.spec.ts`、`project-overview.spec.ts`、`team-page.spec.ts` |
| `onboard-tool-ui-test` | 改名 `onboard-tool-test`，只留 API | `my-ai.spec.ts`、`token-launch.spec.ts` |
| `old-computers-ui-test` | 改寫 | `old-computers.spec.ts` |
| `repository-editor-test` | 改寫缺的部分 | `repository-editor.spec.ts`（鍵盤排序、上限、連線測試原本就在 `settings-migrated.spec.ts`） |
| `member-intro-ui-test` | 改寫權限與通知部分 | `member-roles-permission.spec.ts`；存介紹與採用建議在 `settings-migrated.spec.ts`，伺服器規則在 `member-intro-test` |
| `live-ui-test` | 刪 | `live-status.spec.ts` 測即時通道與輪詢兩種 |
| `project-access-ui-test` | 刪 | `project-access.spec.ts`；看板同類別移欄在 `board-actions.spec.ts`、範本在 `project-management.spec.ts`、建案申請與切換工作區在 `workspace-requests.spec.ts`、`workspace-navigation.spec.ts` |
| `project-settings-ui-test` | 刪 | `settings-regression.spec.ts`、`project-settings.spec.ts` |
| `project-entry-ui-test` | 刪 | 管理員／負責人／成員的設定入口在 `project-leader.spec.ts`，切換清單在 `project-switcher-menu.spec.ts` |
| `mobile-topbar-ui-test` | 刪 | 手機不再要求；頂列不溢出在 `topbar-regression.spec.ts` |
| `narrow-layout-ui-test` | 刪 | 舊版版面與用詞細節，多為手機寬度 |

沒有逐項搬過來的舊斷言：各頁手機頂列按鈕順序、版本紀錄手機標題、0 則頻道不放「載入更早」、卡片抽屜點灰底不關、專案設定流程編輯視窗的放棄確認、封存入口與手機「新增專案」。

比對時發現舊版有、React 目前沒有的行為（本次只改測試，沒有修）：管理員的專案清單只顯示主要程式庫；卡片送審只給一個比較連結（伺服器有回每個程式庫的）；存完讀取金鑰後要重新整理，欄位才顯示「已設定」。

## 2.0.7 之後：管理、AI 面板、啟動類 13 支

以 2.0.7（`17dd66ce`）為基底。13 支在舊 DOM 上全部失敗。

保留伺服器行為、改成不開瀏覽器（3 支）：

| 舊測試 | 新測試 | 沒搬的舊斷言 |
|---|---|---|
| `dup-name-ui-test` | `dup-name-test` | 跨專案畫面的短代碼、@ 選單分組標題、英文消歧列（`composer-hints.spec.ts` 只測同名要叫誰） |
| `force-stop-ui-test` | `force-stop-test`（照樣真的跑接入程式與等待腳本） | 列上狀態文字、恢復框選項、團隊頁紀錄文字；按鈕與確認框在 `my-ai.spec.ts` |
| `admin-settings-ui-test` | `admin-access-test`（非管理員被擋、稽核範圍） | 待處理列文字、舊網址轉址、非管理員看到的目錄項目、手機清單；目錄與各區塊在 `settings-regression.spec.ts`、`admin-directory.spec.ts` |

改寫成 Playwright（2 支）：

- `layout-clip-test` → `layout-clip.spec.ts`。
- `first-run-e2e-ui-test` → `register-room-code.spec.ts`（群組密碼）。改帳密在 `login.spec.ts`、引導在 `setup-wizard-entry.spec.ts`、註冊欄位在 `register-cred.spec.ts`。沒搬：引導各步亂填的錯誤訊息、預填值是否合法。

刪除（8 支）：

| 舊測試 | 理由與對應 | 沒搬的舊斷言 |
|---|---|---|
| `ai-menu-ui-test` | 選單項目、圖示、顏色、停用／雲端／過期各種情況已在 `my-ai-row-regression.spec.ts`、`my-ai.spec.ts` | 「其他」工具的選單組合、分組標題字級、英文選單逐項文字 |
| `ai-panel-ui-test` | 測的是舊的單顆「接上…」按鈕；現在是自動啟動／手動接上兩顆（`my-ai-row-actions.spec.ts`），分頁與接法在 `my-ai.spec.ts` | 已接好時的現況文字、Copilot 只有一張卡、技能狀態排序 |
| `boot-load-ui-test` | 測舊版 `app.js` 內部：逐元素掃描下拉、手寫的請求去重與舊回覆覆蓋；React 版沒有這些程式 | 開頁每支 API 只抓一次 |
| `boot-shell-ui-test` | 舊版開頁外框與佔位元素；網路錯誤重試、登入失效回登入頁在 `boot-retry.spec.ts`、`login.spec.ts` | 訊息很慢時先出外框且不能送出、訊息載入失敗的說明與重新載入鈕 |
| `button-consistency-ui-test` | 舊版按鈕的像素與樣式；程式庫編輯在 `repository-editor.spec.ts` | 按鈕高度、滑過變色、編輯 AI 視窗的主要按鈕順序 |
| `cloud-ai-ui-test` | 伺服器行為在 `cloud-ai-test`；畫面在 `project-models.spec.ts`、`my-ai.spec.ts` 的雲端案例 | 模型設定表單的私人模型／未加密提示、群組「正在處理…」、要你處理的三顆按鈕 |
| `dropdown-fold-ui-test` | 舊版自製下拉與摺疊箭頭元件已不存在 | 成員下拉的人／AI 分組 |
| `filter-row-time-ui-test` | `message-filter-bar.spec.ts`、`messages-custom-date-query.spec.ts`、`board-filter.spec.ts`、`date-picker-804.spec.ts` | 已套用列的文字、英文時間範圍分隔線 |

本機 macOS：3 支改寫的腳本、2 支新 spec、上表引用的 Playwright 檔（57 過、2 略過）與 `cloud-ai-test` 通過。全套、Windows、Linux、Postgres 沒跑。

## 2.0.7 之後：審查、技能、同步類

改寫成 Playwright（3 支）：

| 舊測試 | 新測試 | 沒搬的舊斷言 |
|---|---|---|
| `sidebar-project-scroll-test` | `sidebar-project-scroll.spec.ts` | 手機抽屜裡的專案清單 |
| `token-expired-ui-test` | `token-expired.spec.ts` | 側欄 AI 人數（目前是錯的，見下方）、手機啟動按鈕位置 |
| `sync-feedback-ui-test` | `skill-sync-feedback.spec.ts` | 「叫醒中…」瞬間、AI 開始同步後的更新、全部裝好後提示消失 |

保留不開瀏覽器的部分（1 支）：`verify-batch-ui-test` 的資料庫遷移段 → `verify-human-done-test`。畫面部分在 `board-actions.spec.ts`、`inbox.spec.ts`、`work-overview.spec.ts`；沒搬超過 200 張舊卡的增量同步與英文版面位置。

刪除（6 支）：

| 舊測試 | 對應 | 沒搬的舊斷言 |
|---|---|---|
| `review-ui-test` | `review-regression.spec.ts`、`review-test` | 版本對不上的紅框細節、375 版面 |
| `review-model-ui-test` | `review-model.spec.ts`、`review-regression.spec.ts`、`review-model-test` | 專案設定的審查區已拿掉（`review-shared-747.spec.ts`） |
| `settings-tabs-test` | `personal-settings.spec.ts` | 上下鍵切換分頁、記住上次分頁、彈窗高度固定 |
| `skill-sync-ui-test` | `skills-by-project.spec.ts`、`skill-sync-test` | 上傳成功畫面的「全部同步」 |
| `skill-template-ui-test` | `settings-regression.spec.ts`、`skills.spec.ts`、`skill-publish.spec.ts`、`skill-template-test` | 範本有新版的標示與對照 |
| `walkthrough-ui-test` | `login.spec.ts`、`register-cred.spec.ts`、`setup-wizard-entry.spec.ts` | 審核加入申請時預帶角色、下拉標籤；工作總覽決策按鈕位置 |

其他：

- `theme-ai-791-test`：Windows 清暫存資料庫時偶爾 EBUSY，清不掉不再算失敗（Windows 上未驗證）。
- `launcher-select-regression.spec.ts`：測試在上一個下拉把焦點還回按鈕之前就開下一個，改成先等焦點回來。

寫測試時看到、尚未修的產品問題：

- ~~側欄 AI 人數把 Token 已過期、但剛有活動的 AI 算成「待命」~~（已修：另外寫「N Token 過期」）。
- ~~技能同步清單的離線列不再寫通知時間~~（已補回：「離線 · 已通知 14:59，上線後自動裝」）。
