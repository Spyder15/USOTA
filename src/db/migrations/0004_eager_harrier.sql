ALTER TABLE "user" ADD COLUMN "referral_code" text;--> statement-breakpoint
UPDATE "user"
SET "referral_code" = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20))
WHERE "referral_code" IS NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "referral_code" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "referred_by_id" text;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_referred_by_id_user_id_fk" FOREIGN KEY ("referred_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_referred_by_idx" ON "user" USING btree ("referred_by_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_referral_code_unique" UNIQUE("referral_code");