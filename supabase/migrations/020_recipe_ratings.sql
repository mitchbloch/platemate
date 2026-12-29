-- Phase 10B: recipe ratings.
--
-- One 1-5 star rating per person per recipe. The whole household can see
-- them (the app shows the average); each person can only write their own, and
-- only for a recipe that belongs to that household.

BEGIN;

CREATE TABLE recipe_ratings (
  recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (recipe_id, user_id)
);

CREATE INDEX idx_recipe_ratings_household ON recipe_ratings(household_id);

CREATE TRIGGER recipe_ratings_updated_at
  BEFORE UPDATE ON recipe_ratings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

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
