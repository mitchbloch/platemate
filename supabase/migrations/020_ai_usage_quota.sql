-- Daily limits on calls to the Claude API.
--
-- Every import and generation first calls consume_ai_quota(), which counts the
-- attempt and says whether it may go ahead. Attempts are counted before the
-- call, so failed and abandoned ones count too.
--
-- The limits live here, not in the app: signed-in users can call this function
-- directly, and a limit passed in as an argument could be raised by the caller.
-- To change one, add a migration that replaces the function.

BEGIN;

CREATE TABLE ai_usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('import', 'generate')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ai_usage_events_user ON ai_usage_events(user_id, kind, created_at DESC);
CREATE INDEX idx_ai_usage_events_time ON ai_usage_events(created_at DESC);

-- No policies and no grants: users can neither read nor reset their own count.
ALTER TABLE ai_usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ai_usage_events FROM PUBLIC, anon, authenticated;

-- Returns 'ok' (and records the attempt), 'user_limit' or 'global_limit'.
CREATE FUNCTION consume_ai_quota(p_kind text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_since timestamptz := now() - interval '24 hours';
  v_user_limit int;
  v_global_limit constant int := 300;  -- all users, both kinds
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_user_limit := CASE p_kind WHEN 'import' THEN 40 WHEN 'generate' THEN 100 END;
  IF v_user_limit IS NULL THEN
    RAISE EXCEPTION 'Unknown kind: %', p_kind;
  END IF;

  -- One caller at a time, so simultaneous requests can't all pass the check.
  PERFORM pg_advisory_xact_lock(hashtext('consume_ai_quota'));

  IF (SELECT count(*) FROM public.ai_usage_events
      WHERE user_id = v_user AND kind = p_kind AND created_at > v_since) >= v_user_limit THEN
    RETURN 'user_limit';
  END IF;

  IF (SELECT count(*) FROM public.ai_usage_events
      WHERE created_at > v_since) >= v_global_limit THEN
    RETURN 'global_limit';
  END IF;

  INSERT INTO public.ai_usage_events (user_id, kind) VALUES (v_user, p_kind);
  DELETE FROM public.ai_usage_events WHERE created_at < now() - interval '30 days';
  RETURN 'ok';
END;
$$;

-- Supabase grants EXECUTE on new functions to anon by default, and revoking
-- from PUBLIC alone doesn't undo that.
REVOKE ALL ON FUNCTION consume_ai_quota(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION consume_ai_quota(text) TO authenticated;

COMMIT;
