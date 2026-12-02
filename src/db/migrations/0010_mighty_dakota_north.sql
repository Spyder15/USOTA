CREATE TABLE "founding_applications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"status" text DEFAULT 'REQUESTED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "founding_applications_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "founding_application_status_valid" CHECK ("founding_applications"."status" in ('REQUESTED', 'WITHDRAWN'))
);
--> statement-breakpoint
ALTER TABLE "founding_applications" ADD CONSTRAINT "founding_applications_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "founding_application_status_created_idx" ON "founding_applications" USING btree ("status","created_at");