# 班聯網 Learn Hub（Hub-Free）定案規格與實作計畫

- **日期**：2026-12-17
- **狀態**：待業主審查規格書與互動原型（[hub-free-ux-prototype.html](../../design/hub-free-ux-prototype.html)）後派工 `t6`
- **架構基準**：[ADR-020 / ADR-021 / ADR-022](../../ADR.md)、[2026-12-10 M6–M10 V2 計畫](./2026-12-10-comclass-m6-m10-revised-v2.md)、[UI/UX SSOT](../../design/2026-12-15-ui-ux-ssot.md)
- **交叉檢核整合**：已完整吸納 Gemini 針對台灣《著作權法》、2026 NotebookLM（Gemini Notebook）實際匯出邊界、Canva／Google Slides 台灣主流載體、冷啟動飛輪、體制內共備／觀課／教學卓越獎佐證與 Gartner 三級信任標章之 6 項修正建議。

---

## §1 戰略定位與 ADR-020 物理／資料隔離

### 1.1 產品定位：從「容易被複製的工具」升級為「開放教案與策展生態護城河」
單純的課堂互動工具隨 AI 普及容易被仿製；**Learn Hub（班聯網公開生態）** 將護城河建立在「可立即執行的活教案、跨版本社群標籤、外掛互動時間軸、教師實戰認證與共備譜系」上，並專注打破台灣現況三大痛點：
1. 打破出版社題庫／標案系統壟斷：同一份開放教案與互動微課可由教師社群同時標註 **康軒／翰林／南一／龍騰／泰宇／三民／跨科自編** 單元。
2. 告別教育大市集「靜態 PDF／PPT 墳場」：不堆砌下載後水土不服的死檔與失效超連結，上架單元為「可直接在教室投影互動、可線上先預覽再一鍵帶回校內改編」的活資源。
3. 讓優質免費資源（YouTube 本土頻道、Canva、Google Slides、PhET 繁中、NTU OCW、MIT OCW、OpenStax）直接串進課堂與自學流程。

### 1.2 嚴格雙產品線隔離（ADR-020 落地）
| 層級 | 校內教學系統（既有） | Learn Hub（`Hub-Free` 新增） |
|---|---|---|
| API 服務 | `apps/api`（`:3001`） | 獨立 `apps/hub-api`（`:3005`）＋ Worker queue `comclass-hub` |
| 資料庫與角色 | `comclass`（`comclass_app`，含校本 RLS） | 獨立 `comclass_hub`（`comclass_hub_app`），**零直連校內 DB** |
| 物件儲存 | Garage bucket `comclass` | 獨立 Garage bucket `comclass-hub`（公開資源經 ClamAV 掃描） |
| 帳號與 JWT | 校內 OIDC／帳號＋`JWT_SECRET` | 獨立 `hub_users`＋獨立 `HUB_JWT_SECRET`（兩端 JWT 互不通用） |
| 網域／入口 | `https://comclass.goluck.uk/` | **雙軌同時支援**：預設 `/hub/*` 路徑（免先改 DNS 即測）＋預留獨立子網域 `HUB_DOMAIN=learn.comclass.goluck.uk`（Caddy `handle /hub/*` 與子網域共用路由） |

### 1.3 校內 ↔ Hub 單向簽章快照橋接
- **推送公開（校內 → Hub）**：校內 `apps/api` 先檢核機構 `hubPublishMode`（`all_closed` 嚴禁發佈）、學生影像 release 閘門、與「著作權清潔檢核」，由伺服器強制剝除 `teacherOnlyNotes`、學生姓名／作答紀錄／班級識別後，產生不可變 JSON 快照並以 HMAC/Ed25519 簽章發送至 `apps/hub-api` 建立 `hub_content_versions` 新版號。原作者日後修改校內私人教案不影響已公開版本。
- **帶回備課（Hub → 校內）**：校內教師點擊「帶回我的備課庫（Fork）」時，以短效單次 bridge state 驗證校內身分，將快照複製為校內新草稿並寫入 `forked_from_hub_version_id` 與署名來源，同時背景遞增來源作品 `fork_count` 與跨校實戰統計。

---

## §2 四類資源納管與 S4 安全嵌入白名單

所有上架資源依以下四類納管，嚴格執行 **零盜載、零播放器遮擋、僅允許白名單安全嵌入**：

| 類型 | `resource_type` | 運作方式 | S4 安全與嵌入硬規則 |
|---|---|---|---|
| **1. 互動積木教案包** | `lesson_pack` | 含講述、測驗、探究三階鷹架、4 級制評分規準、白板樣板之不可變快照。 | 推送前強制剝除 `teacherOnlyNotes` 與一切 PII；前端僅以受限 Markdown／SVG 安全元件渲染，禁止 `dangerouslySetInnerHTML`。 |
| **2. 外部資源互動疊加層** | `interactive_video` / `embedded_deck` | ① **YouTube 互動微課**：保留原創頻道流量，於時間軸 `t_sec` 設定選擇題／思考題／停頓點。<br>② **Canva 公開檢視連結／Google Slides**：老師直接貼入既有簡報連結，並在右側或下方疊加隨堂投票、提問與反思積木。<br>③ **PhET 繁中／OpenStax／MIT OCW**：直接嵌入試驗／教科書頁面搭配引導任務。 | ① **YouTube 嚴守 ToS**：嚴禁任何浮層蓋在播放器畫面、廣告或控制列上；時間點一到透過 IFrame API 呼叫 `pauseVideo()`，於**播放器側邊或下方**展開互動卡片。<br>② **嚴格 CSP `frame-src` 白名單＋URL 正規化**：僅允許 `youtube.com/embed/`、`youtube-nocookie.com/embed/`、`canva.com/design/.../view?embed`、`docs.google.com/presentation/d/.../embed`、`phet.colorado.edu`、`openstax.org`、`ocw.mit.edu`、`ocw.aca.ntu.edu.tw`；非白名單 URL 一律降級為外部安全新分頁連結（`rel="noopener noreferrer"`），禁止隨意 iframe。<br>③ `sandbox` 限縮權限，防止第三方視框跳轉頂層或竊取儲存。 |
| **3. 無學生影像公開 VOD** | `public_vod` | 教師另錄的自學解說影片（HLS＋繁中字幕 `.vtt`＋時間軸檢核點），或教師本人語音／板書導讀。 | 依 ADR-021：校內課堂錄影若含學生影像或未取得全體有效 release 一律在伺服器端阻擋上架 Hub；私有 origin＋短效簽章 HLS，撤權後 0 可播放。 |
| **4. 公開直播預告櫥窗** | `live_showcase` | 跨校公開觀課、輔導團研習講座、專家分享預告與唯讀進入／錄影轉 VOD 入口。 | MVP **無聊天室、無打賞功能**，降低兒少與法務風險；可匯出 `.ics` 行事曆提醒。 |

---

## §3 台灣《著作權法》與 CC 合規雙防線

### 3.1 重大法規修正：放棄第 46 條對 Hub 的不當依賴
- **法律真相**：台灣《著作權法》第 46 條遠距教學合理使用條款**強制要求「採取合理技術措施，防止未有學校學籍或未經選課之人接收」**。
- **結論**：Learn Hub 為「訪客免登入即可瀏覽」的公開平台，**完全不受第 46 條保護**。老師在校內可合理使用的出版社課本截圖、參考書試題掃描、新聞配圖，一旦直接發佈到公開 Learn Hub 即構成違法公開傳輸／重製。

### 3.2 防線一：發佈前「著作權清潔檢核（Copyright Hygiene）」
不論來自校內一鍵推送或 Hub 直接建立，發佈公開前強制經過兩步閘門：
1. **AI／規則預掃描**：檢查文字、圖片與附件檔名／OCR 訊號，偵測是否疑似含「康軒／翰林／南一／龍騰課本習作截圖」「新聞轉貼全文」「未附授權圖檔」或疑似學生姓名／班級字樣；命中時標示黃／紅燈，紅燈項目必須刪除或替換為**合法外部純連結（YouTube / Canva / Google Slides / 官方公開網頁）** 才可送出。
2. **四項強制具結聲明（伺服器端記錄版本與時間戳記）**：
   - 本資源內容為本人原創，或已合法取得公開分享與改作授權；
   - 已移除所有出版社教科書／題庫商掃描圖片、試題文字與未授權素材；
   - 不包含任何學生影像、聲音、姓名、座號或可識別個資；
   - 外部嵌入來源（如 YouTube / Canva / Google Slides）係由原權利人公開發佈且未破壞原授權標示。

### 3.3 防線二：台灣 ISP 避風港制度（《著作權法》第 90 條之 4～12 Notice & Takedown）
建立可審計的法遵流程（保留所有時間戳記與紀錄於 `hub_takedown_cases` 與 `hub_moderation_logs`）：
1. **權利人通知（Notice）**：任何資源頁底部皆有「著作權或內容疑慮通知」固定入口；提交權利人身分、主張侵權網址與具體項目、善意聲明後建案（或處理兒少／個資緊急檢舉）。
2. **快速取下與清索引（Takedown）**：管理員審核確認（或高風險個資自動暫停公開）後：
   - **立即撤權**：`hub_content_versions.status` 轉為 `takedown`、公開詳情頁改回 410／下架說明頁、簽章 HLS／附件 URL 立即失效、自搜尋／首頁推薦／策展卡片即時移除（同步清理搜尋索引）；
   - **轉知上傳者**：系統自動發信／站內通知原上傳者取下原因與依據。
3. **回覆（反通知 Counter-Notice）**：上傳者可於 10 日內提交未侵權證明與回復通知（依法定規範處理回復或通知原權利人 10 個工作日內起訴期）。
4. **三次侵權終止服務條款（Repeat Infringer Policy，第 90-4 條要件）**：`hub_users.infringement_strikes` 累計取下紀錄達 **3 次** 時，自動凍結該帳號公開發佈權限（仍保留既有授權撤回申訴管道）。

### 3.4 CC 授權引擎與 Hub-Commerce 硬隔離
- `license_type` 枚舉：`cc_by`、`cc_by_sa`、`cc_by_nc_sa`、`cc0`、`external_embed_only`、`all_rights_reserved`（註：僅限未來的自製商業授權，**外部嵌入或含 `CC BY-NC-SA` 如 MIT OCW 之作品，底層 DB constraint 硬鎖 `commerce_eligible = false`**，永遠只能留於 `Hub-Free`，無法進入未來 `Hub-Commerce` 付費包）。
- **Fork 授權繼承檢核**：基於 `cc_by_nc_sa` 或 `cc_by_sa` 改編時，伺服器強制目標版本沿用相容 SA/NC 條款，並於版面鎖定「改編自＋原作者＋MIT 第三方 Fair Use 素材提醒」。

---

## §4 NotebookLM（Gemini Notebook）2026 實戰雙向交換

依 2026 年真實工具邊界設計，**不採違反條款的逆向爬蟲、也不假設不存在的原生匯出功能**：

1. **ComClass → NotebookLM（輸出標準備課來源包）**：
   - 在任何 Hub 資源／策展包點擊 **「帶去 NotebookLM 二創」**，即時打包下載：
     - `lesson-sources.md`（乾淨結構化講義、108 課綱指標、學習重點，已剝除教師備註與敏感資料）
     - `reference-links.txt`（該教案所有 YouTube、PhET、MIT OCW、OpenStax 網址純文字清單，老師貼進 NotebookLM 即可匯入來源）。
2. **NotebookLM → ComClass（支援 2026 真實匯出格式，絕不造假不存在的測驗 CSV）**：
   - **① 閃卡 CSV 原生直接匯入**：解析 NotebookLM Studio 下載的閃卡 CSV（`question/front, answer/back`），一鍵轉為課堂互動抽卡／隨堂快問快答積木。
   - **② Google Docs／純文字學習指南貼上 → AI 結構化解析成測驗與講述積木**：因 2026 年 NotebookLM 測驗無原生 CSV 匯出、報告匯出為 Google Docs／Markdown，教師直接從 NotebookLM 或 Google Docs 複製測驗／學習指南文字貼上，由 ComClass 內建平價 AI 經 Zod schema 解析為可編輯的選擇／簡答／講述積木（保留老師確認編修步驟）。
   - **③ 語音導覽（Audio Overview MP3/WAV）與心智圖圖檔匯入**：上傳後走 `comclass-hub` Worker **ClamAV 掃描＋圖片去 EXIF＋音訊安全轉檔**後掛為課前預習或自學聽力積木。
3. **公開筆記本連結卡（降級為選配，明確標示帳號門檻）**：
   - 允許老師貼入 NotebookLM 公開連結作為補充資源，但 UI 必標註 **「開啟需登入 Google 帳號；若為學校教育帳號分享可能受縣市網域限制」**，避免訪客誤會系統故障，核心體驗一律以匯入轉成「免登入可互動活積木」為主。
4. **架構預留**：於 `apps/hub-api` 抽象 `ExternalAiNotebookAdapter` 介面，未來若有學校採購 Gemini Notebook Enterprise API（Vertex AI Search），可無縫掛接直連匯入。

---

## §5 冷啟動飛輪、本土種子分層、體制內誘因與 Gartner 三級信任標章

### 5.1 冷啟動三箭齊發（解決 Day-1 空城與持續餵養生態）
1. **免費單點飛輪工具「YouTube／簡報互動微課產生器」**：
   - 不需要老師先學完整套 ComClass 備課系統，首頁顯眼處即提供「貼上 YouTube 影片網址 → 15 秒依字幕生成 3 個時間軸檢核提問（或貼 Canva／Google Slides 網址疊加隨堂投票）」的立即可用工具；
   - 儲存到個人備課區時，在送出面板提供**明確的非強迫勾選**：「同時完成著作權清潔檢核並公開分享到 Learn Hub（保留您的署名，馬上賺取 AI 備課額度）」。以高頻自用工具順手養大開放生態。
2. **分學段台灣本土＋國際種子策展包（30–50 份高頻單元上線即備齊）**：
   - **國小／國中**：對齊康軒／翰林／南一高難度痛點單元（如八年級牛頓運動定律、七年級細胞與顯微鏡），主力串接 **LIS 情境科學教材（YouTube）、均一教育平台、臺北酷課雲、PhET 繁中互動模擬、臺灣吧、泛科學**；
   - **高中／高職**：對齊龍騰／泰宇／三民與 **108 課綱彈性自主學習／探究與實作**，串接 **教育部學科中心與群科中心公開影片、台大開放式課程（NTU OCW）**；
   - **雙語／資優延伸專區**：嚴選 **MIT OCW、OpenStax、TED-Ed** 搭配 AI 繁中導讀與三階鷹架。
3. **輔導團與學科中心專屬策展主頁（Org/PLC Showcase）**：
   - 為各縣市 **國教輔導團、高中學科／群科中心、教師專業學習社群（PLC）** 提供專屬聚合頁面與認證徽章，一鍵收納研習公開教案與活動紀錄。

### 5.2 台灣體制內真正認帳的誘因（Schema 原生預留）
在資料庫預設紀錄體制內評鑑／敘獎／研習採計所需數據（不與密碼學簽章綁死，採白話官方格式匯出）：
- **共備與公開授課佐證欄位**：`co_authors`（共備成員陣列）、`plc_name`（社群名稱）、`linked_observation_count`（實際以此教案辦理校內／公開觀議課場次）；支持一鍵匯出 **《108 課綱共備與公開授課佐證表》**。
- **教學卓越獎擴散實證欄位**：`adopted_schools_count`（跨校採用校數）、`adopted_counties_count`（跨縣市數）、`fork_lineage_depth`（被改編傳承深度）。
- **備課互助點數（Give-to-Get）**：新增獨立計量表 `hub_contributor_credits`（嚴格與金錢分潤帳本分離），老師分享 1 份通過清潔檢核並獲真實課堂採用／或完善時間軸檢核點的資源，可自動獲贈平台 AI 備課算力額度，直接用於「NotebookLM 文字轉積木」「舊檔匯入」或「多版本對齊整理」。

### 5.3 品質過濾、防死連結與 Gartner 2026 三級信任標章
1. **三級信任標章（`trust_tier`）＋ AI 來源透明度（`ai_provenance`）**：
   - `ai_draft`（灰藍）：**AI 輔助草稿・待實戰驗證**（例如 MIT OCW 剛由 AI 轉譯、或新生成尚未經真實課堂測試）；
   - `classroom_tested`（青綠）：**教師實戰採用（已上線 N 班）**（串接校內課堂實際採用開課次數，防止灌水）；
   - `peer_verified`（金琥珀）：**輔導團／同儕檢核認證**（經社群或同儕專家覆核）。
2. **兩層漸進篩選（無壓迫感、零文字牆）**：
   - 第一層：`學段 × 學科 × 資源型態`；
   - 第二層（折疊進階）：`教科書版本（康軒/翰林/南一/龍騰/泰宇/三民/自編）× 108 課綱指標 × 教室設備門檻（免平板純投影 / 需生生用平板 / 在家自學）× 時長 × 信任等級`。
3. **死連結自動巡檢 Worker**：每 24 小時抽檢外部 URL（YouTube oEmbed／Canva／Google Slides／OER）；連續 48 小時異常標記 `link_status = broken`、從預設排序降權並通知作者與開放替代建議。
4. **個人化管理工具**：`hub_collections`（Wakelet 式主題策展清單）、`hub_bookmarks`（個人自訂彩色便利貼標籤＋私密備註）、來源版本溫和更新提示（不覆蓋已 Fork 教案）、學生自主學習時數與進度條接軌校內週誌。

### 5.4 前端介面「去法務化／去工程化」硬規範（2026-12-17 UX 審查定案）
為確保一般台灣 K12 教師第一眼將 Learn Hub 視為減負備課工具而非合規展示板，以下規範於實作切片 2 時強制遵守（不弱化任何後端／資料庫法務防線）：

1. **主導覽列精簡 3 顆按鈕＋後台嚴格隔離**：
   - 一般用戶／教師端僅顯示 **`找現成教案`**、**`把影片／簡報變互動課`**、**`我的備課袋`**（課程詳情頁由點擊卡片進入，附返回鈕，不常駐主選單）。
   - 第 90-4 條避風港治理與侵權累計後台抽離為獨立管理員路由（僅 `role === 'admin'|'moderator'` 可見），一般教師與訪客永遠不見「治理」或侵權累計警告。
2. **探索首頁搜尋＋學段×學科直覺化＋卡片瘦身**：
   - 頂部必備 **關鍵字搜尋框**，直接並排 **學段**（含收斂進篩選的「雙語／資優延伸」）與 **學科**（國語文／英文／數學／自然理化／社會／探究與實作），版本對應與教室設備收進折疊篩選。
   - 首頁禁用 `OER`、`MIT OCW`、`YouTube IFrame`、`youtube-nocookie.com` 等術語；資源卡片頂部最多留 **2 顆標籤**（信任標章＋時長／設備，如 `15 分鐘・免平板`），卡片內明示**單元對應與內容物摘要**（如「內含：3 題影片互動問答＋4 級制評分標準」），授權條款與低調的「回報內容問題」文字連結收於詳情頁底部。
3. **微課產生器兩段式「先爽用、公開分享時才彈窗確認」**：
   - 頁面採全寬專注編修（不放置右半邊法務牆）；提供雙主動作：**`存到我的班級直接上課`**（零法務攔截直接寫入私人草稿，修正私人儲存被卡住之流程缺陷）與 **`同時分享給全台老師（獲贈 +10 AI 備課額度）`**。
   - 僅於點擊「同時分享給全台老師」時跳出溫和的 **`公開分享前快速確認`** 彈窗，靜默執行預檢（僅掃到疑似課本圖片才柔性提醒移除），並將法條理由收折於「為什麼公開分享前需要確認？」小問號內。
4. **台灣教師白話文案對照**：

| 禁用工程／法務詞 | 強制採用台灣現場白話 |
|---|---|
| `OER` / `MIT OCW`（首頁按鈕與主標題） | `免費教學資源`（雙語資源收於「雙語／資優延伸」篩選） |
| `百寶箱・輔導團・治理` | `我的備課袋`（管理員治理獨立後台） |
| `NotebookLM 雙向交換` | `搭配 NotebookLM 做音檔／閃卡` |
| `著作權清潔檢核（台灣法遵閘門）` | `公開分享前快速確認` |
| `帶回我的校內備課庫（一鍵改編）` | `複製到我的班級使用` |
| `YouTube IFrame` / embed URL 顯示 | 隱藏技術字眼，改顯示原頻道名稱（如 `來源：LIS 情境科學教材`） |

### 5.5 生態共創聯盟入口（防止 AI 克隆孤島：縣市教網節點 × 創始共創夥伴）
為避免縣市教育網路中心或外部團隊僅複製開源程式碼另建孤立空站，Learn Hub 於不打擾日常備課前提下設置「加入共創聯盟」雙入口：
1. **輕量擺位（不動 3 顆主導覽）**：頂部導覽列最右側放置次要按鈕 **`加入共創聯盟`**，並於探索首頁資源卡片下方放置簡潔橫幅卡片，引導縣市教網中心主任、校長、輔導團與名師進入共創聯盟頁。
2. **雙角色利益說帖與申請登記**：
   - **縣市教網中心／學校／輔導團**：主打「資料 100% 留於自家自架機房且無縫接入全國活教案池（零冷啟動）＋ 免費縣市／輔導團冠名專區 ＋ 跨縣市採用數與公立推廣 KPI 報表」，直接受理節點申請。
   - **教師與共備社群（PLC）**：主打「現已上線的 AI 備課額度與《108 課綱共備與公開授課佐證表》＋ 創始共創夥伴預告（企業 CSR 教案懸賞、純原創深度專題課程包與家長端延伸服務透明分潤）」。
   - **公益紅線不變**：明確宣示非商業 CC 授權教案與外部教學影片互動層永遠免費開放，分潤池嚴格限於作者獨立授權之純原創深度內容，絕不違反 CC BY-NC-SA 條款。

---

## §6 獨立 PostgreSQL Schema（`comclass_hub` 14 張表規劃）

> 所有表皆存在於獨立資料庫 `comclass_hub`，由獨立帳號 `comclass_hub_app` 存取，絕不掛載任何校內學生個資表或 `public_paid` 金錢欄位。

1. `hub_users`：`id (UUID PK)`, `email (UNIQUE)`, `display_name`, `avatar_url`, `role ('creator'|'learner'|'moderator'|'admin')`, `linked_school_org_hash`（單向雜湊僅供統計跨校/跨縣市不反查個資）, `county_code`（縣市代碼如 `TPE`/`TXG` 供擴散統計）, `school_tier`（國小/國中/高中職/大專）, `bio`, `plc_badge`, `infringement_strikes (INT DEFAULT 0)`, `publishing_suspended (BOOLEAN DEFAULT false)`, `created_at`。
2. `hub_resources`：`id (UUID PK)`, `author_id (FK -> hub_users)`, `slug (UNIQUE)`, `resource_type ('lesson_pack'|'interactive_video'|'embedded_deck'|'public_vod'|'live_showcase')`, `title`, `summary`, `subject`, `grade_band`, `duration_bucket`, `hardware_tier ('projector_only'|'student_tablets'|'self_paced')`, `trust_tier ('ai_draft'|'classroom_tested'|'peer_verified')`, `ai_provenance ('human'|'ai_assisted'|'notebooklm_derived')`, `license_type`, `commerce_eligible (BOOLEAN NOT NULL DEFAULT false CHECK (NOT (license_type IN ('cc_by_nc_sa','external_embed_only') AND commerce_eligible)))`, `latest_version_id`, `forked_from_version_id`, `fork_lineage_depth (INT DEFAULT 0)`, `adopted_schools_count (INT DEFAULT 0)`, `adopted_counties_count (INT DEFAULT 0)`, `fork_count (INT DEFAULT 0)`, `bookmark_count (INT DEFAULT 0)`, `status ('active'|'takedown_pending'|'takedown'|'archived')`, `search_tsv (tsvector)`。
3. `hub_content_versions`（不可變發布快照）：`id (UUID PK)`, `resource_id (FK)`, `version_num (INT)`, `snapshot_json (JSONB NOT NULL)`（含積木結構、時間軸檢核點、NotebookLM 摘要包、來源署名）, `embed_provider ('none'|'youtube'|'canva'|'google_slides'|'phet'|'openstax'|'mit_ocw'|'ntu_ocw'|'hls_vod')`, `embed_url`, `link_status ('healthy'|'degraded'|'broken')`, `link_checked_at`, `co_authors (JSONB)`, `plc_name`, `linked_observation_count (INT DEFAULT 0)`, `copyright_declaration_json (JSONB NOT NULL)`, `provenance_signature (TEXT)`, `published_at`。
4. `hub_resource_taxonomy`（多版本教科書與 108 課綱對齊標籤，支援社群建議）：`id`, `resource_id`, `publisher ('kang_hsuan'|'han_lin'|'nan_yi'|'lung_teng'|'tai_yu'|'san_min'|'cross_disciplinary')`, `unit_label`, `curriculum_codes (TEXT[])`, `verified_by_count (INT DEFAULT 1)`。
5. `hub_video_checkpoints`（YouTube / VOD 時間軸互動疊加與簡報互動層）：`id`, `version_id`, `trigger_type ('timestamp_sec'|'slide_index')`, `trigger_value (INT)`, `prompt_type ('single_choice'|'reflection'|'checkpoint_note')`, `payload_json (JSONB NOT NULL)`。
6. `hub_media_assets`（VOD、NotebookLM 語音導覽、心智圖等檔案，儲存於 `comclass-hub` bucket）：`id`, `version_id`, `asset_type ('vod_hls'|'caption_vtt'|'audio_overview'|'mindmap_image')`, `original_key`, `clean_key`, `scan_status ('pending'|'scanning'|'ready'|'quarantined'|'failed')`, `exif_stripped (BOOLEAN)`, `student_release_verified (BOOLEAN NOT NULL DEFAULT false)`, `deleted_at`。
7. `hub_collections`（Wakelet 式主題策展清單與輔導團專頁）：`id`, `owner_id`, `title`, `description`, `visibility ('private'|'unlisted'|'public'|'plc_showcase')`, `plc_name`, `county_code`, `created_at`。
8. `hub_collection_items`：`id`, `collection_id`, `resource_id`, `sort_order`, `curator_note`（導讀為什麼要看這一筆的引導語）。
9. `hub_bookmarks`（個人彩色便利貼與備忘）：`id`, `user_id`, `resource_id`, `tag_label`, `tag_color`, `personal_note`, `last_seen_version_num`, `created_at`, `UNIQUE(user_id, resource_id)`。
10. `hub_learner_progress`（自學者微課進度與檢核點完成紀錄）：`id`, `user_id`, `resource_id`, `version_id`, `completed_checkpoints (JSONB)`, `watched_seconds (INT)`, `notes_text`, `updated_at`。
11. `hub_practice_reviews`（教師兩題快速實戰回饋，禁止文字謾罵灌水）：`id`, `resource_id`, `reviewer_id`, `ease_score (1..5)`, `fit_level ('remedial'|'general'|'advanced')`, `classroom_note`, `verified_adopted (BOOLEAN)`, `created_at`, `UNIQUE(resource_id, reviewer_id)`。
12. `hub_takedown_cases`（台灣《著作權法》第 90-4 條 Notice & Takedown 案例與三次侵權稽核）：`id`, `resource_id`, `version_id`, `case_type ('copyright'|'privacy_student'|'child_safety'|'broken_link')`, `reporter_email`, `reporter_name`, `claim_detail`, `status ('open'|'taken_down'|'counter_noticed'|'restored'|'dismissed')`, `takedown_at`, `counter_notice_at`, `resolved_at`, `audit_trail_json (JSONB)`。
13. `hub_contributor_credits`（Give-to-Get 平台 AI 備課額度帳本，與金錢交易零關聯）：`id`, `user_id`, `delta (INT)`, `reason ('publish_verified'|'checkpoint_remix'|'ai_import_redeem')`, `reference_resource_id`, `created_at`。
14. `hub_partner_applications`（縣市教網中心節點／輔導團專區申請與創始共創夥伴登記）：`id (UUID PK)`, `partner_type ('county_node'|'plc_showcase'|'creator_fellow')`, `org_name`, `county_code`, `contact_name`, `contact_email`, `subject_focus`, `status ('pending'|'approved'|'active')`, `created_at`。

---

## §7 兩切片落地順序（待定案後派工 `t6`）

### 切片 1：獨立底座、快照橋接、合規掃描與避風港治理
1. **Docker／Compose／Caddy／Env 雙軌擴充**：新增 `comclass_hub` DB（或同一 PG 實例獨立 DB＋獨立 `comclass_hub_app` role）、Garage `comclass-hub` bucket、`apps/hub-api`（`:3005`）、Worker `comclass-hub` queue（含 ClamAV 掃描、HLS/音訊處理、每 24 小時死連結巡檢）、Caddy 支援 `/hub/*` ＋ `HUB_DOMAIN`。
2. **DB Migration 與合約**：`packages/hub-db`（14 張表）＋ `packages/contracts/src/hub*.ts`（含 `ExternalAiNotebookAdapter` 介面）。
3. **核心 API**：獨立註冊登入（`hub_users`）、校內簽章推送快照（強制剝除 PII＋著作權清潔預掃＋ADR-021 檢核）、Fork 帶回校內、CC/NC 硬阻斷、Notice & Takedown 流程與三次侵權停權測試、Give-to-Get 點數計算、以及共創聯盟節點／夥伴申請 API。
4. **整合測試與安全測試**：跨資料庫零直連驗證、HLS 撤權 404/403、IDOR、跨租戶/個資剝除驗證、3 次侵權停權與反通知流程測試。

### 切片 2：公開探索前台、互動微課產生器、NotebookLM 交換、個人策展與視覺驗收
1. **5 載具公開前台（淺色日間高對比，全按鈕 `>= 48px`，嚴格落實 §5.4 去法務化／去工程化）**：
   - `找現成教案` 首頁（關鍵字搜尋＋學段×學科直覺篩選、折疊版本/設備條件、瘦身卡片最多 2 標籤＋時長與內容物摘要、底部共創聯盟輕量橫幅）；
   - `試看這堂課` 詳情頁（由點擊卡片進入，依各資源動態載入專屬檢核題與 YouTube 零遮擋側/下檢核、Canva／Google Slides 疊加互動、無學生影像 VOD 播放、2 秒實戰評價、頁尾低調授權列與「回報內容問題」）；
   - `把影片／簡報變互動課` 與 `分享我的原創完整教案` 雙模式產生器（全寬專注編修；主動作「存到我的班級直接上課」零攔截，點擊「同時分享給全台老師」才彈出「公開分享前快速確認」）；
   - `搭配 NotebookLM 做音檔／閃卡` 面板（來源包下載＋閃卡 CSV／文字轉積木／語音 MP3 匯入）；
   - `我的備課袋`（彩色便利貼、Wakelet 策展清單、共備影響力與一鍵匯出《108 課綱共備與公開授課佐證表》）、`加入共創聯盟`（縣市教網節點 × 創始共創老師雙說帖與申請）、＋ **獨立管理員內容把關後台**（僅管理員可見）。
2. **全量驗證**：RTL＋Playwright 多終端 E2E（訪客瀏覽→生成互動微課→私人存班零攔截→自願公開確認→管理員取下→校內一鍵推送與帶回）＋ 5 載具量測＋ **`deepseek-v4.1-flash-1214` 視覺自審**，最後合併部署 Mac Mini 並做三層生產煙測。
