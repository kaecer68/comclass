-- ComClass M6：AI Task Registry 種子（可重複套用）
-- 用途：tutor_socratic 僅核准國中／高中使用 MiniMax-M3.1-Flash；
--       國小（elementary）無 approved 列，registry 一律 fail closed。
INSERT INTO ai_task_registry
  (task_key, provider, model, display_name, min_stage, max_stage, enabled, approval_status, cost_tier, notes)
VALUES
  ('tutor_socratic', 'litellm', 'MiniMax-M3.1-Flash', 'MiniMax M3.1 Flash', 'junior', 'high', true, 'approved', 'low',
   'M6-B 生產煙測與 M6-C 200 題評測通過；國小未核准。'),
  ('portfolio_draft', 'litellm', 'MiniMax-M3.1-Flash', 'MiniMax M3.1 Flash', 'junior', 'high', true, 'approved', 'medium',
   'M8A 學習歷程草稿＋規準評量草稿；國小 fail closed（模板降級）。'),
  ('parent_digest', 'litellm', 'MiniMax-M3.1-Flash', 'MiniMax M3.1 Flash', 'junior', 'high', true, 'approved', 'medium',
   'M8A 家長白話報告草稿；國小 fail closed（模板降級）。')
ON CONFLICT (task_key, provider, model) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  min_stage = EXCLUDED.min_stage,
  max_stage = EXCLUDED.max_stage,
  enabled = EXCLUDED.enabled,
  approval_status = EXCLUDED.approval_status,
  cost_tier = EXCLUDED.cost_tier,
  notes = EXCLUDED.notes,
  updated_at = now();
