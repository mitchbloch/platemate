-- Rules for sharing and household membership that only the app followed so
-- far, and a fix for managing members.
--
-- 1. A share link belongs to the household that owns the recipe.
-- 2. The public share page never shows an email address as the sharer's name.
-- 3. A household with members always has an admin.
-- 4. Removing a member also changes the invite code and moves them off the
--    household, in one step.
-- 5. Admins can change roles. The rules for this looked up household_members
--    from inside its own policies, which Postgres rejects as infinite
--    recursion, so promoting, demoting and removing members always failed.
--
-- To undo: restore the recipe_shares policies from 016 and the two functions
-- from 017 and 016, GRANT UPDATE ON recipe_shares TO authenticated, drop
-- the trigger and remove_household_member, restore the household_members
-- policies from 009. Links revoked in step 1 stay revoked.

BEGIN;

-- ── 1. Share links ──

-- None expected: the app always files a link under the recipe's household
UPDATE recipe_shares s SET revoked_at = now()
WHERE s.revoked_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM recipes r WHERE r.id = s.recipe_id AND r.household_id = s.household_id);

DROP POLICY IF EXISTS "Members create their own shares" ON recipe_shares;
CREATE POLICY "Members create their own shares" ON recipe_shares
  FOR INSERT WITH CHECK (
    household_id IN (SELECT user_household_ids())
    AND created_by = auth.uid()
    AND EXISTS (SELECT 1 FROM recipes r WHERE r.id = recipe_id AND r.household_id = recipe_shares.household_id)
  );

-- The app only ever sets revoked_at, so that is all users may change
REVOKE UPDATE ON recipe_shares FROM anon, authenticated;
GRANT UPDATE (revoked_at) ON recipe_shares TO authenticated;

-- As in 017, plus the household match and the name check
CREATE OR REPLACE FUNCTION get_shared_recipe(token_input text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public
    AS $$
DECLARE
  share recipe_shares%ROWTYPE;
  result jsonb;
BEGIN
  SELECT * INTO share
  FROM recipe_shares
  WHERE token = token_input AND revoked_at IS NULL;

  IF share.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'recipeId', r.id,
    'sharedBy', CASE WHEN p.display_name LIKE '%@%' THEN NULL ELSE p.display_name END,
    'recipe', jsonb_build_object(
      'title', r.title,
      'description', r.description,
      'cuisine', r.cuisine,
      'mealType', r.meal_type,
      'difficulty', r.difficulty,
      'servings', r.servings,
      'totalTimeMinutes', r.total_time_minutes,
      'ingredients', r.ingredients,
      'instructions', r.instructions,
      'nutrition', r.nutrition,
      'dietaryFlags', COALESCE(r.dietary_flags, '[]'::jsonb),
      'tags', COALESCE(r.tags, '[]'::jsonb),
      'imageUrl', r.image_url,
      'isSlowCooker', r.is_slow_cooker,
      'sourceUrl', r.source_url,
      'sourceName', r.source_name
    )
  ) INTO result
  FROM recipes r
  LEFT JOIN user_profiles p ON p.id = share.created_by
  WHERE r.id = share.recipe_id AND r.household_id = share.household_id;

  IF result IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE recipe_shares SET view_count = view_count + 1 WHERE id = share.id;
  RETURN result;
END;
$$;

-- As in 016, plus the household match
CREATE OR REPLACE FUNCTION save_shared_recipe(token_input text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public
    AS $$
DECLARE
  share recipe_shares%ROWTYPE;
  src recipes%ROWTYPE;
  target_household uuid;
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO share FROM recipe_shares WHERE token = token_input AND revoked_at IS NULL;
  IF share.id IS NULL THEN
    RAISE EXCEPTION 'This link is no longer active';
  END IF;

  SELECT active_household_id INTO target_household FROM user_profiles WHERE id = auth.uid();
  IF target_household IS NULL OR NOT EXISTS (
    SELECT 1 FROM household_members WHERE household_id = target_household AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'No active household';
  END IF;

  IF EXISTS (SELECT 1 FROM recipes WHERE id = share.recipe_id AND household_id = target_household) THEN
    RETURN jsonb_build_object('recipeId', share.recipe_id, 'existing', true);
  END IF;

  SELECT * INTO src FROM recipes WHERE id = share.recipe_id AND household_id = share.household_id;
  IF src.id IS NULL THEN
    RAISE EXCEPTION 'This link is no longer active';
  END IF;

  INSERT INTO recipes (
    household_id, title, source_url, source_name, description, cuisine, meal_type,
    difficulty, servings, total_time_minutes, ingredients, instructions, nutrition,
    dietary_flags, tags, image_url, is_slow_cooker
  ) VALUES (
    target_household, src.title, src.source_url, src.source_name, src.description, src.cuisine, src.meal_type,
    src.difficulty, src.servings, src.total_time_minutes, src.ingredients, src.instructions, src.nutrition,
    src.dietary_flags, src.tags, src.image_url, src.is_slow_cooker
  ) RETURNING id INTO new_id;

  UPDATE recipe_shares SET save_count = save_count + 1 WHERE id = share.id;
  RETURN jsonb_build_object('recipeId', new_id, 'existing', false);
END;
$$;

-- ── 2. A household keeps an admin ──

CREATE FUNCTION keep_household_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  heir uuid;
BEGIN
  IF OLD.role <> 'admin' OR (TG_OP = 'UPDATE' AND NEW.role = 'admin' AND NEW.household_id = OLD.household_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Locked so two admins can't step down at the same moment
  PERFORM 1 FROM public.households WHERE id = OLD.household_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN OLD;  -- the household itself is being deleted
  END IF;

  IF EXISTS (SELECT 1 FROM public.household_members
             WHERE household_id = OLD.household_id AND id <> OLD.id AND role = 'admin') THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT id INTO heir FROM public.household_members
    WHERE household_id = OLD.household_id AND id <> OLD.id
    ORDER BY created_at LIMIT 1;
    IF heir IS NULL THEN
      RETURN OLD;  -- the last member may leave
    END IF;
    IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = OLD.user_id) THEN
      -- The admin's account was deleted: the longest-standing member takes over
      UPDATE public.household_members SET role = 'admin' WHERE id = heir;
      RETURN OLD;
    END IF;
  END IF;

  RAISE EXCEPTION 'A household needs at least one admin' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER keep_household_admin
  BEFORE UPDATE OR DELETE ON household_members
  FOR EACH ROW EXECUTE FUNCTION keep_household_admin();

-- ── 3. Changing roles ──

-- SECURITY DEFINER, like user_household_ids(), so policies on
-- household_members can use it without recursing
CREATE FUNCTION user_admin_household_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT household_id FROM public.household_members WHERE user_id = auth.uid() AND role = 'admin';
$$;

DROP POLICY IF EXISTS "Admins can update members" ON household_members;
CREATE POLICY "Admins can update members" ON household_members
  FOR UPDATE USING (household_id IN (SELECT user_admin_household_ids()));
REVOKE UPDATE ON household_members FROM anon, authenticated;
GRANT UPDATE (role) ON household_members TO authenticated;

-- Neither ever worked. Joining goes through join_household_by_code and
-- removing through remove_household_member, below.
DROP POLICY IF EXISTS "Admins can insert members" ON household_members;
DROP POLICY IF EXISTS "Admins can remove members" ON household_members;

-- ── 4. Removing a member ──

-- Returns the new invite code, or null to someone removing themselves
CREATE FUNCTION remove_household_member(p_household uuid, p_user uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := auth.uid();
  new_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
BEGIN
  IF caller IS NULL OR (caller <> p_user AND NOT EXISTS (
    SELECT 1 FROM public.household_members
    WHERE household_id = p_household AND user_id = caller AND role = 'admin'
  )) THEN
    RAISE EXCEPTION 'Only household admins can remove members' USING ERRCODE = 'insufficient_privilege';
  END IF;

  DELETE FROM public.household_members WHERE household_id = p_household AND user_id = p_user;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not a member of this household' USING ERRCODE = 'no_data_found';
  END IF;

  -- Their app falls back to another household they belong to, or to setup
  UPDATE public.user_profiles
  SET active_household_id = (
    SELECT household_id FROM public.household_members WHERE user_id = p_user ORDER BY created_at LIMIT 1
  )
  WHERE id = p_user AND active_household_id = p_household;

  UPDATE public.households SET invite_code = new_code WHERE id = p_household;

  RETURN CASE WHEN caller = p_user THEN NULL ELSE new_code END;
END;
$$;

-- ── 5. Signed-in functions are for signed-in users ──

-- Supabase grants anon access to new functions, so revoke it by name
REVOKE ALL ON FUNCTION keep_household_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION user_admin_household_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION user_admin_household_ids() TO authenticated;
REVOKE ALL ON FUNCTION remove_household_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION remove_household_member(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION create_household_with_member(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION join_household_by_code(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION regenerate_invite_code(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION save_shared_recipe(text) FROM anon;

COMMIT;
