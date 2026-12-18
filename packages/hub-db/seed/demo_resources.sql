-- Hub-Free 台灣 K12 種子示範資料（可重複執行）
INSERT INTO hub_users (id, email, password_hash, display_name, role, county_code, school_tier)
VALUES ('0194a000-0000-7000-8000-000000000001', 'hub-seed-teacher@example.tw', 'seed$disabled', '種子示範教師', 'creator', 'TPE', '高中職')
ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, role = EXCLUDED.role;

INSERT INTO hub_resources (id, author_id, slug, resource_type, title, summary, subject, grade_band, duration_bucket, hardware_tier, trust_tier, ai_provenance, license_type, visibility, commerce_eligible, latest_version_id, status)
VALUES
('0194a000-0000-7000-8000-000000000101', '0194a000-0000-7000-8000-000000000001', 'seed-lis-newton-inertia', 'interactive_video', 'LIS 國中理化：牛頓第一運動定律與慣性', '用日常公車與滑板情境，帶學生在影片時間軸回答慣性檢核題。', '自然科學', '國中', '15 分鐘', 'projector_only', 'classroom_tested', 'human', 'cc_by', 'public', false, '0194a000-0000-7000-8000-000000000201', 'active'),
('0194a000-0000-7000-8000-000000000102', '0194a000-0000-7000-8000-000000000001', 'seed-phet-canva-fractions', 'embedded_deck', 'PhET × Canva：國小等值分數互動課', '結合互動模擬與 Canva 簡報，讓學生用披薩與分數條比較等值分數。', '數學', '國小', '20 分鐘', 'projector_only', 'peer_verified', 'human', 'cc_by_sa', 'public', false, '0194a000-0000-7000-8000-000000000202', 'active'),
('0194a000-0000-7000-8000-000000000103', '0194a000-0000-7000-8000-000000000001', 'seed-google-slides-water', 'embedded_deck', 'Google 簡報：高中探究水資源與校園節水', '以校園用水數據帶動探究提問，適合高中探究與實作課程。', '探究與實作', '高中', '25 分鐘', 'student_tablets', 'classroom_tested', 'ai_assisted', 'cc_by_nc_sa', 'public', false, '0194a000-0000-7000-8000-000000000203', 'active'),
('0194a000-0000-7000-8000-000000000104', '0194a000-0000-7000-8000-000000000001', 'seed-mit-ocw-calculus', 'interactive_video', 'MIT 開放課程：雙語微積分導讀與檢核', '以雙語方式導讀極限概念，搭配中文檢核題與反思筆記。', '數學', '雙語／資優延伸', '30 分鐘', 'self_paced', 'ai_draft', 'notebooklm_derived', 'external_embed_only', 'public', false, '0194a000-0000-7000-8000-000000000204', 'active')
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title, summary = EXCLUDED.summary, subject = EXCLUDED.subject,
  grade_band = EXCLUDED.grade_band, duration_bucket = EXCLUDED.duration_bucket,
  hardware_tier = EXCLUDED.hardware_tier, trust_tier = EXCLUDED.trust_tier,
  ai_provenance = EXCLUDED.ai_provenance, license_type = EXCLUDED.license_type,
  visibility = EXCLUDED.visibility, latest_version_id = EXCLUDED.latest_version_id,
  status = EXCLUDED.status, updated_at = now();

INSERT INTO hub_content_versions (id, resource_id, version_num, snapshot_json, embed_provider, embed_url, link_status, co_authors, plc_name, linked_observation_count, copyright_declaration_json, published_at, status)
VALUES
('0194a000-0000-7000-8000-000000000201', '0194a000-0000-7000-8000-000000000101', 1, '{"schemaVersion":1,"blocks":[{"id":"seed-b1","type":"presentation","phase":"in_class","order":0,"title":"牛頓第一運動定律","curriculumCodes":["INd-IV-1"],"payload":{"slides":[{"title":"慣性觀察","markdown":"觀察公車煞車時乘客身體的變化。"}]}}]}'::jsonb, 'youtube', 'https://www.youtube-nocookie.com/embed/1D8T5mNq8qY', 'healthy', '["LIS 情境科學教材"]'::jsonb, '國中自然共備社群', 2, '{"originalWork":true,"noTextbookScans":true,"noStudentPii":true,"embedSourceAuthorized":true}'::jsonb, now(), 'active'),
('0194a000-0000-7000-8000-000000000202', '0194a000-0000-7000-8000-000000000102', 1, '{"schemaVersion":1,"blocks":[{"id":"seed-b2","type":"presentation","phase":"in_class","order":0,"title":"等值分數","curriculumCodes":["N-3-2"],"payload":{"slides":[{"title":"披薩分數","markdown":"用分數條找出和 1/2 相等的分數。"}]}}]}'::jsonb, 'canva', 'https://www.canva.com/design/DAFdemoFractions/view?embed', 'healthy', '["國小數學共備團"]'::jsonb, '國小數學共備團', 1, '{"originalWork":true,"noTextbookScans":true,"noStudentPii":true,"embedSourceAuthorized":true}'::jsonb, now(), 'active'),
('0194a000-0000-7000-8000-000000000203', '0194a000-0000-7000-8000-000000000103', 1, '{"schemaVersion":1,"blocks":[{"id":"seed-b3","type":"presentation","phase":"in_class","order":0,"title":"校園水資源探究","curriculumCodes":["探究與實作"],"payload":{"slides":[{"title":"水的旅程","markdown":"從校園水表數據提出可探究的問題。"}]}}]}'::jsonb, 'google_slides', 'https://docs.google.com/presentation/d/1DemoWaterSlides/embed', 'healthy', '[]'::jsonb, '高中探究社群', 1, '{"originalWork":true,"noTextbookScans":true,"noStudentPii":true,"embedSourceAuthorized":true}'::jsonb, now(), 'active'),
('0194a000-0000-7000-8000-000000000204', '0194a000-0000-7000-8000-000000000104', 1, '{"schemaVersion":1,"blocks":[{"id":"seed-b4","type":"presentation","phase":"pre_class","order":0,"title":"極限概念導讀","curriculumCodes":["F-12A-1"],"payload":{"slides":[{"title":"Limit","markdown":"What happens as x approaches a value?"}]}}]}'::jsonb, 'mit_ocw', 'https://ocw.mit.edu/courses/18-01sc-single-variable-calculus-fall-2010/', 'healthy', '["MIT OCW"]'::jsonb, '雙語數學延伸社群', 0, '{"originalWork":true,"noTextbookScans":true,"noStudentPii":true,"embedSourceAuthorized":true}'::jsonb, now(), 'active')
ON CONFLICT (id) DO UPDATE SET snapshot_json = EXCLUDED.snapshot_json, embed_provider = EXCLUDED.embed_provider, embed_url = EXCLUDED.embed_url, link_status = 'healthy';

INSERT INTO hub_video_checkpoints (id, version_id, trigger_type, trigger_value, prompt_type, payload_json)
VALUES
('0194a000-0000-7000-8000-000000000301', '0194a000-0000-7000-8000-000000000201', 'timestamp_sec', 30, 'single_choice', '{"prompt":"公車突然煞車時，乘客身體會往哪裡傾？","options":["往前","往後","不動"],"answer":0}'::jsonb),
('0194a000-0000-7000-8000-000000000302', '0194a000-0000-7000-8000-000000000201', 'timestamp_sec', 75, 'reflection', '{"prompt":"請用慣性解釋為什麼安全帶很重要。"}'::jsonb),
('0194a000-0000-7000-8000-000000000303', '0194a000-0000-7000-8000-000000000202', 'slide_index', 1, 'single_choice', '{"prompt":"哪一個分數和 1/2 相等？","options":["2/4","1/3","3/5"],"answer":0}'::jsonb),
('0194a000-0000-7000-8000-000000000304', '0194a000-0000-7000-8000-000000000203', 'slide_index', 2, 'reflection', '{"prompt":"校園裡哪一個用水情境最值得優先改善？"}'::jsonb),
('0194a000-0000-7000-8000-000000000305', '0194a000-0000-7000-8000-000000000204', 'timestamp_sec', 45, 'single_choice', '{"prompt":"當 x 越來越接近 2，f(x) 會接近哪個值？","options":["4","2","0"],"answer":0}'::jsonb)
ON CONFLICT (id) DO UPDATE SET payload_json = EXCLUDED.payload_json, trigger_value = EXCLUDED.trigger_value;

INSERT INTO hub_resource_taxonomy (id, resource_id, publisher, unit_label, curriculum_codes, verified_by_count)
VALUES
('0194a000-0000-7000-8000-000000000401', '0194a000-0000-7000-8000-000000000101', 'cross_disciplinary', '牛頓第一運動定律', ARRAY['INd-IV-1'], 3),
('0194a000-0000-7000-8000-000000000402', '0194a000-0000-7000-8000-000000000102', 'nan_yi', '等值分數', ARRAY['N-3-2'], 2),
('0194a000-0000-7000-8000-000000000403', '0194a000-0000-7000-8000-000000000103', 'lung_teng', '探究與實作：水資源', ARRAY['探究與實作'], 1),
('0194a000-0000-7000-8000-000000000404', '0194a000-0000-7000-8000-000000000104', 'cross_disciplinary', '雙語微積分極限', ARRAY['F-12A-1'], 1)
ON CONFLICT (id) DO UPDATE SET unit_label = EXCLUDED.unit_label, curriculum_codes = EXCLUDED.curriculum_codes;
