CREATE UNIQUE INDEX IF NOT EXISTS session_participants_student_alias_uq
  ON session_participants (session_id, anon_alias)
  WHERE node_role = 'student';
