-- Accountability: payments coming in and going out.
--
-- A name, a positive amount in cents, a direction ("in" = receiving, "out" =
-- making), an optional due date and a settled flag. Synced like the other plan
-- tables: client_id per user, the device's clock in updated_at, deletes as
-- tombstones.
--
-- day is nullable for a payment with no due date, the same way a task without one
-- is still a task. position preserves the list order across devices.

CREATE TABLE IF NOT EXISTS "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"name" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"direction" text DEFAULT 'out' NOT NULL,
	"day" date,
	"done" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);

DO $$ BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_profiles_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "profiles"("id") ON DELETE cascade;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_user_client_idx"
	ON "payments" ("user_id", "client_id");
CREATE INDEX IF NOT EXISTS "payments_user_day_idx"
	ON "payments" ("user_id", "day");

-- Same RLS as every other synced table: enabled, forced, own rows only.
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payments_select_own" ON "payments";
CREATE POLICY "payments_select_own" ON "payments" FOR SELECT TO authenticated USING (user_id = auth.uid()::uuid);
DROP POLICY IF EXISTS "payments_insert_own" ON "payments";
CREATE POLICY "payments_insert_own" ON "payments" FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid()::uuid);
DROP POLICY IF EXISTS "payments_update_own" ON "payments";
CREATE POLICY "payments_update_own" ON "payments" FOR UPDATE TO authenticated USING (user_id = auth.uid()::uuid) WITH CHECK (user_id = auth.uid()::uuid);
DROP POLICY IF EXISTS "payments_delete_own" ON "payments";
CREATE POLICY "payments_delete_own" ON "payments" FOR DELETE TO authenticated USING (user_id = auth.uid()::uuid);
