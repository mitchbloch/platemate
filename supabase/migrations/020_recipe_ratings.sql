-- Phase 11B: recipe ratings.
--
-- One 1-5 star rating per person per recipe. The whole household can see
-- them (the app shows the average); each person can only write their own, and
-- only for a recipe that belongs to that household. Leaving the household
-- removes your ratings there, so the average only counts current members.

BEGIN;

CREATE TABLE recipe_ratings (
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  household_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recipe_id, user_id),
  FOREIGN KEY (household_id, user_id)
    REFERENCES household_members(household_id, user_id) ON DELETE CASCADE
);

CREATE INDEX idx_recipe_ratings_member ON recipe_ratings(household_id, user_id);

CREATE TRIGGER recipe_ratings_updated_at
  BEFORE UPDATE ON recipe_ratings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Since 2026-10-30 Supabase no longer grants the API access to new tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON recipe_ratings TO authenticated;

ALTER TABLE recipe_ratings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Household members can select ratings" ON recipe_ratings
  FOR SELECT USING (household_id IN (SELECT user_household_ids()));
CREATE POLICY "Members can insert their own ratings" ON recipe_ratings
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND household_id IN (SELECT user_household_ids())
    AND EXISTS (
      SELECT 1 FROM recipes r
      WHERE r.id = recipe_ratings.recipe_id AND r.household_id = recipe_ratings.household_id
    )
  );
CREATE POLICY "Members can update their own ratings" ON recipe_ratings
  FOR UPDATE USING (user_id = auth.uid() AND household_id IN (SELECT user_household_ids()))
  WITH CHECK (
    user_id = auth.uid()
    AND household_id IN (SELECT user_household_ids())
    AND EXISTS (
      SELECT 1 FROM recipes r
      WHERE r.id = recipe_ratings.recipe_id AND r.household_id = recipe_ratings.household_id
    )
  );
CREATE POLICY "Members can delete their own ratings" ON recipe_ratings
  FOR DELETE USING (user_id = auth.uid());

COMMIT;
