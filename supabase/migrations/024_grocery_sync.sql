-- 024: Update a grocery list in place instead of rebuilding it.
--
-- grocery_list_items
--   match_key: which recipe ingredient a recipe row stands for. NULL on rows
--     people added, and on rows made before this migration (the next update of
--     that list fills it in).
--   recipe_quantity, recipe_unit: what recipes add to a row someone added
--     ("Eggs 12" of our own, plus 3), so our own amount is never overwritten.
--   plus_some: some recipe also needs an unmeasured amount ("1 tsp + some").
-- grocery_lists
--   built_from: the planned recipes and servings the list was last built from,
--     as {recipe id: servings or null}, to tell when the plan has changed.
-- meal_plan_recipes
--   A recipe can be planned once per week. Of any duplicates, the one with
--   chosen servings is kept.
--
-- The app version before this one keeps working with it applied.
-- Rollback: drop both indexes and the five columns. The removed duplicates only
-- come back from a backup.

BEGIN;

ALTER TABLE grocery_list_items
  ADD COLUMN match_key text,
  ADD COLUMN recipe_quantity numeric,
  ADD COLUMN recipe_unit text,
  ADD COLUMN plus_some boolean NOT NULL DEFAULT false;

ALTER TABLE grocery_lists ADD COLUMN built_from jsonb;

-- NULLs never collide, so this only concerns recipe rows
CREATE UNIQUE INDEX grocery_list_items_match_key ON grocery_list_items (grocery_list_id, match_key);

DELETE FROM meal_plan_recipes WHERE id IN (
  SELECT id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY meal_plan_id, recipe_id ORDER BY servings_override IS NULL, id
    ) AS copy
    FROM meal_plan_recipes
  ) numbered WHERE copy > 1
);
CREATE UNIQUE INDEX meal_plan_recipes_plan_recipe ON meal_plan_recipes (meal_plan_id, recipe_id);

COMMIT;
