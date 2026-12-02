CREATE TABLE "retopup_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"requested_base_units" numeric(78, 0) NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retopup_request_amount_positive" CHECK ("retopup_requests"."requested_base_units" > 0)
);
--> statement-breakpoint
ALTER TABLE "retopup_requests" ADD CONSTRAINT "retopup_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "retopup_request_user_key_unique" ON "retopup_requests" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "retopup_request_user_created_idx" ON "retopup_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE TRIGGER retopup_requests_immutable BEFORE UPDATE OR DELETE ON "retopup_requests"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();