-- Phone-to-phone check-offs (Phase 11A).
--
-- The app sends each check-off over a private Realtime Broadcast channel named
-- grocery-live:<grocery_lists.id>. Private channels are authorized by RLS on
-- realtime.messages: SELECT to receive, INSERT to send. Both are limited to
-- members of the household that owns the list.

BEGIN;

CREATE POLICY "Household members can receive grocery check-offs"
  ON realtime.messages FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.grocery_lists gl
      WHERE 'grocery-live:' || gl.id::text = realtime.topic()
        AND gl.household_id IN (SELECT public.user_household_ids())
    )
  );

CREATE POLICY "Household members can send grocery check-offs"
  ON realtime.messages FOR INSERT TO authenticated
  WITH CHECK (
    extension = 'broadcast'
    AND EXISTS (
      SELECT 1 FROM public.grocery_lists gl
      WHERE 'grocery-live:' || gl.id::text = realtime.topic()
        AND gl.household_id IN (SELECT public.user_household_ids())
    )
  );

COMMIT;
