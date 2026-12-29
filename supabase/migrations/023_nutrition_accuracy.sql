-- 023: What the app needs for per-person nutrition.
--
-- household_size: how many people eat the planned meals. Weekly totals are
--   divided by it.
-- nutrition_stale: the ingredients changed after the nutrition was estimated.
--
-- Additive: the app version before this one keeps working with it applied.
-- Rollback: drop both columns.

BEGIN;

ALTER TABLE households ADD COLUMN household_size smallint NOT NULL DEFAULT 2
  CHECK (household_size BETWEEN 1 AND 12);

ALTER TABLE recipes ADD COLUMN nutrition_stale boolean NOT NULL DEFAULT false;

COMMIT;
