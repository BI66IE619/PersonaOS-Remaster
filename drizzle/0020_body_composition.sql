-- Body composition from a smart scale, carried on the daily health row.
--
-- Renpho (and any other scale that publishes to Health Connect) writes weight and
-- body-composition records; the Health Connect reader folds the latest of each per
-- day onto that day's row. All nullable: a source may report only weight, and a
-- phone without a scale reports none of it, so the existing activity rows are
-- untouched.
--
-- BMI is derived from weight and height at read time rather than stored, so there is
-- one number to keep right instead of two that can disagree.

ALTER TABLE "health_daily"
	ADD COLUMN IF NOT EXISTS "weight_kg" real,
	ADD COLUMN IF NOT EXISTS "body_fat_pct" real,
	ADD COLUMN IF NOT EXISTS "body_water_kg" real,
	ADD COLUMN IF NOT EXISTS "bmr_kcal" real,
	ADD COLUMN IF NOT EXISTS "lean_mass_kg" real,
	ADD COLUMN IF NOT EXISTS "height_m" real;
