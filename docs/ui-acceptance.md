# PLAT-682 開源版畫面驗收對照

下表列出 39 項畫面驗收，依群組 14997、14998 提供的文字情境逐項對照。平台設定採 PO 的 15004 更正，回歸卡採 15005、15009 的操作說明，邀請、平台保存設定與審核分頁採 15022、15023 的開源契約。`scripts/` 可用 `node scripts/run-all.js --no-retry <檔名>` 單獨執行，`web/e2e/` 可用 `npx playwright test -c web/playwright.config.ts <檔名>` 執行。瀏覽器案例需要已安裝 Chrome 或 Edge，公司目錄案例另需 OpenSSL 與 LDAP 相依套件。

| 原驗收檔（省略 `-ui-test.js`） | 開源測試 | 核對行為 |
|---|---|---|
| workspace-create | web/e2e/workspace-requests.spec.ts | 在畫面建立工作區，從切換清單選取新區，重新載入。 |
| workspace-switch | web/e2e/workspace-navigation.spec.ts | 雙向切換時核對兩區不同的專案、卡與訊息。 |
| workspace-admin | web/e2e/workspace-requests.spec.ts | 管理員可加成員並存政策，一般成員無新增鈕，政策唯讀。 |
| workspace-settings | web/e2e/workspace-requests.spec.ts | 在次區儲存建案政策後核對主區政策。 |
| workspace-second-settings | web/e2e/workspace-requests.spec.ts | 管理員切換次區三種政策，成員登入後核對申請入口及唯讀政策。 |
| workspace-invite | workspace-invite-ui-test.js | 同一邀請分別選唯讀與專案管理員。清單與受邀頁顯示專案權限、職稱，加入後回讀兩個專案的角色，並核對房間碼標籤。 |
| workspace-second-invite | web/e2e/workspace-admission.spec.ts | 英文受邀頁顯示次工作區與邀請角色；既有帳號遇重名改用伺服器建議後加入，新帳號設帳密後直接進次區。 |
| workspace-full-app | web/e2e/workspace-navigation.spec.ts、web/e2e/workspace-requests.spec.ts | 實際切區、看專案／看板／群聊／待處理、建案和審查後返回。 |
| plat388-workspace-pending | web/e2e/workspace-navigation.spec.ts | 依 15009 攔住主區尚未完成的 ACK，切次區沒有該通知，切回主區重新看到並確認同一筆通知。 |
| roster | web/e2e/project-membership.spec.ts | 核對成員角色控制、啟用狀態、AI 與所屬人類。 |
| project-roles | web/e2e/project-membership.spec.ts | 加成員、改為唯讀、重新登入後成員寫入按鈕隱藏；唯讀看板也沒有可見的新增卡片入口。 |
| project-visibility | web/e2e/project-membership.spec.ts | 非成員先看到公開專案，改私有後消失，另一公開專案仍可見。 |
| directory-login | directory-ldaps-test.js、directory-browser-check.mjs | 本機 TLS 目錄、未准入者提示、已連結者公司登入、切回本機帳密登入。 |
| directory-invite | directory-browser-check.mjs | 本機 TLS 目錄查詢、錯誤收件人提示、發邀請；受邀者以公司帳密或已驗證的公司裝置加入指定工作區。 |
| reauth | web/e2e/project-delete.spec.ts | 使用帳密裝置登入，刪除前再驗證，接著變更政策免重驗。 |
| platform-settings | web/e2e/workspace-admission.spec.ts、admin-settings-ui-test.js、backup-ui-test.js | 平台管理員查版本、示範資料與備份，修改附件預設；工作區管理員無平台入口，直接開網址回待處理。工作區保存可覆寫及繼承；移出僅影響該區。 |
| project-statuses | web/e2e/project-management.spec.ts、project-access-ui-test.js | 在瀏覽器新增、編輯、排序自訂欄，拖卡後核對顯示位置與資料庫回讀的欄位，再刪欄並驗證移卡。 |
| project-templates | web/e2e/project-management.spec.ts | 新建私有範本、自訂欄、再建專案並驗證儲存的可見度和欄位。 |
| project-create-repo | web/e2e/project-management.spec.ts | 不完整 URL 提示、合法 URL 與分支儲存後讀回。 |
| project-creation-entries | web/e2e/workspace-requests.spec.ts | 需核准時，從工作區開啟建案申請表。 |
| project-creation-policy | web/e2e/workspace-requests.spec.ts | 管理員依序儲存三種政策，以成員登入核對需核准政策。 |
| project-creation-request | web/e2e/workspace-requests.spec.ts | 提交含理由的申請，在清單開啟，也可撤回。 |
| project-creation-request-review | web/e2e/workspace-requests.spec.ts | 核准後建立專案、駁回後顯示已拒絕。 |
| project-creation-request-live | web/e2e/project-request-inbox.spec.ts、web/e2e/workspace-requests.spec.ts | 收件匣第一頁顯示 50 筆與伺服器總數 51。送出、撤回、他人駁回及關閉申請後，審核或申請者的開啟畫面自動更新。 |
| project-creation-request-pagination-race | web/e2e/project-request-inbox.spec.ts | 攔截下一頁，新增一筆後先確認總數 52，再放行舊回應，確認 52 個不同 ID 都可見。 |
| project-creation-request-stale-inbox | web/e2e/project-request-inbox.spec.ts | 降級後先清空畫面才放行舊 200；恢復角色並載入有效清單後才放行舊 403，驗證兩次都保留最新權限與結果。 |
| project-request-dialog-race | web/e2e/workspace-requests.spec.ts | 舊版第一筆明細延遲至第二筆載入後才回傳；兩版均檢查連點核准或駁回各只送一次。 |
| project-identity | web/e2e/project-management.spec.ts | 新建時檢查重複代號、再以新代號建立並讀回。 |
| audit-log | web/e2e/project-management.spec.ts | 依類型、專案、操作者與日期區間篩選並讀第二頁，清單無修改／刪除控制。 |
| delete-policy | web/e2e/project-delete.spec.ts | 管理員在復原期限設定調整政策。 |
| recovery-window | web/e2e/project-delete.spec.ts | 核對復原截止時間及畫面上的剩餘天數。 |
| restore-exit | web/e2e/project-delete.spec.ts、message-recovery-ui-test.js | 復原專案為封存、還原群聊、離開復原畫面後重開群聊。 |
| message-clear | message-recovery-ui-test.js | 取消清空保留原文，輸入專案名並再驗證後清空，再批次復原。 |
| message-delete | message-recovery-ui-test.js | 單則刪除可取消，確認後顯示佔位，復原後顯示原文。 |
| message-poll | message-recovery-ui-test.js | 另一端刪除／復原後，本頁不重新整理也同步。以 LIVE=0 驗證輪詢。 |
| plat76 | blocked-card-ui-test.js | 要求補充後計數移除、決策卡清單與左側數字一致、受阻原因展開並取得焦點。 |
| plat381 | web/e2e/project-leader.spec.ts | 頭像與齒輪選單、leader 專案範圍、加入／技能審核延遲轉交及版面寬度。 |
| plat388-stale-read | inbox-read-race-ui-test.js、web/e2e/inbox-read-race.spec.ts | 延遲真實清單回應，先標讀、交錯標讀、失敗回復、新信仍顯示。 |
| plat388-unseen-read | inbox-read-race-ui-test.js | 未顯示新通知前直接開對話，再釋放舊清單，僅其他對話仍未讀。 |
