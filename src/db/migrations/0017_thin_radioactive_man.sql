CREATE TABLE "kyc_identity_details" (
	"submission_id" text PRIMARY KEY NOT NULL,
	"encrypted_details" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kyc_identity_details" ADD CONSTRAINT "kyc_identity_details_submission_id_kyc_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."kyc_submissions"("id") ON DELETE cascade ON UPDATE no action;