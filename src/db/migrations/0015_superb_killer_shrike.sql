CREATE TABLE "retopup_request_events" (
	"id" text PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"event_type" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retopup_event_type_valid" CHECK ("retopup_request_events"."event_type" in ('REVIEW_STARTED', 'WITHDRAWN'))
);
--> statement-breakpoint
ALTER TABLE "retopup_request_events" ADD CONSTRAINT "retopup_request_events_request_id_retopup_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."retopup_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "retopup_request_events" ADD CONSTRAINT "retopup_request_events_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "retopup_event_once" ON "retopup_request_events" USING btree ("request_id","event_type");--> statement-breakpoint
CREATE TRIGGER retopup_request_events_immutable BEFORE UPDATE OR DELETE ON "retopup_request_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE FUNCTION validate_retopup_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request_owner text;
BEGIN
  SELECT user_id INTO request_owner FROM retopup_requests WHERE id = NEW.request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Re-top-up request not found.'; END IF;
  IF NEW.event_type = 'WITHDRAWN' AND NEW.actor_user_id <> request_owner THEN
    RAISE EXCEPTION 'Only the request owner may withdraw it.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "user" WHERE id = NEW.actor_user_id AND account_status = 'ACTIVE'
      AND (NEW.event_type <> 'REVIEW_STARTED' OR role = 'admin')
  ) THEN RAISE EXCEPTION 'An active authorized actor is required.'; END IF;
  IF NEW.event_type = 'REVIEW_STARTED' AND EXISTS (
    SELECT 1 FROM retopup_request_events WHERE request_id = NEW.request_id AND event_type = 'WITHDRAWN'
  ) THEN RAISE EXCEPTION 'A withdrawn request cannot be reviewed.'; END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER retopup_event_valid BEFORE INSERT ON "retopup_request_events"
  FOR EACH ROW EXECUTE FUNCTION validate_retopup_event();