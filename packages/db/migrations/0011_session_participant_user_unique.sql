-- M3.5-fix: prevent duplicate session_participants rows for the same user (double-click race).
-- Anonymous guests have user_id IS NULL and are excluded by the partial index.
CREATE UNIQUE INDEX IF NOT EXISTS session_participants_session_user_uq
  ON session_participants (session_id, user_id)
  WHERE user_id IS NOT NULL;
