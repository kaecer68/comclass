-- M6-B：蘇格拉底 AI 助教——課堂級開關與提示層級上限

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS ai_tutor_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_tutor_max_hint integer NOT NULL DEFAULT 2
    CHECK (ai_tutor_max_hint BETWEEN 0 AND 3);
