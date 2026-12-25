-- M5-D-fix：跨機構 Fork 計數（SECURITY DEFINER，只回傳純數字，零洩漏他校內容）
CREATE OR REPLACE FUNCTION count_cross_org_forks(
  author_id uuid,
  org_id uuid,
  period_start timestamptz,
  period_end timestamptz
) RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)
  FROM lessons AS child
  WHERE child.forked_from_id IN (
          SELECT id FROM lessons WHERE lessons.author_id = $1 AND lessons.org_id = $2
        )
    AND child.org_id <> $2
    AND child.author_id <> $1
    AND child.created_at >= $3
    AND child.created_at < $4;
$$;

REVOKE ALL ON FUNCTION count_cross_org_forks(uuid, uuid, timestamptz, timestamptz) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'comclass_app') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION count_cross_org_forks(uuid, uuid, timestamptz, timestamptz) TO comclass_app';
  END IF;
END $$;
