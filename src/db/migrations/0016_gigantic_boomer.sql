CREATE TABLE "monthly_roi_closings" (
	"id" text PRIMARY KEY NOT NULL,
	"period" text NOT NULL,
	"input_kind" text NOT NULL,
	"value_scaled" numeric(78, 0) NOT NULL,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monthly_roi_closings_period_unique" UNIQUE("period"),
	CONSTRAINT "monthly_roi_period_valid" CHECK ("monthly_roi_closings"."period" ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "monthly_roi_kind_valid" CHECK ("monthly_roi_closings"."input_kind" in ('PERCENT', 'USDT_AMOUNT')),
	CONSTRAINT "monthly_roi_reason_valid" CHECK (length("monthly_roi_closings"."reason") between 10 and 500)
);
--> statement-breakpoint
CREATE TABLE "monthly_roi_events" (
	"id" text PRIMARY KEY NOT NULL,
	"closing_id" text NOT NULL,
	"revision" integer NOT NULL,
	"event_type" text NOT NULL,
	"input_kind" text NOT NULL,
	"value_scaled" numeric(78, 0) NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monthly_roi_event_type_valid" CHECK ("monthly_roi_events"."event_type" in ('REVISED', 'FINALIZED', 'CORRECTED')),
	CONSTRAINT "monthly_roi_event_kind_valid" CHECK ("monthly_roi_events"."input_kind" in ('PERCENT', 'USDT_AMOUNT')),
	CONSTRAINT "monthly_roi_event_reason_valid" CHECK (length("monthly_roi_events"."reason") between 10 and 500),
	CONSTRAINT "monthly_roi_event_revision_positive" CHECK ("monthly_roi_events"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "monthly_roi_closings" ADD CONSTRAINT "monthly_roi_closings_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_roi_events" ADD CONSTRAINT "monthly_roi_events_closing_id_monthly_roi_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."monthly_roi_closings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_roi_events" ADD CONSTRAINT "monthly_roi_events_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_roi_event_revision_unique" ON "monthly_roi_events" USING btree ("closing_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_roi_finalized_once" ON "monthly_roi_events" USING btree ("closing_id") WHERE "monthly_roi_events"."event_type" = 'FINALIZED';--> statement-breakpoint
CREATE TRIGGER monthly_roi_closings_immutable BEFORE UPDATE OR DELETE ON "monthly_roi_closings"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER monthly_roi_events_immutable BEFORE UPDATE OR DELETE ON "monthly_roi_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE FUNCTION validate_monthly_roi_actor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_id text;
BEGIN
  IF TG_TABLE_NAME = 'monthly_roi_closings' THEN actor_id := NEW.created_by;
  ELSE actor_id := NEW.actor_user_id; END IF;
  IF NOT EXISTS (SELECT 1 FROM "user" WHERE id = actor_id AND role = 'admin' AND account_status = 'ACTIVE') THEN
    RAISE EXCEPTION 'An active admin is required.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER monthly_roi_closing_actor BEFORE INSERT ON "monthly_roi_closings"
  FOR EACH ROW EXECUTE FUNCTION validate_monthly_roi_actor();--> statement-breakpoint
CREATE TRIGGER monthly_roi_event_actor BEFORE INSERT ON "monthly_roi_events"
  FOR EACH ROW EXECUTE FUNCTION validate_monthly_roi_actor();--> statement-breakpoint
CREATE FUNCTION validate_monthly_roi_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  initial_row monthly_roi_closings%ROWTYPE;
  previous_row monthly_roi_events%ROWTYPE;
  is_finalized boolean;
BEGIN
  SELECT * INTO initial_row FROM monthly_roi_closings WHERE id = NEW.closing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Monthly input not found.'; END IF;
  SELECT * INTO previous_row FROM monthly_roi_events WHERE closing_id = NEW.closing_id ORDER BY revision DESC LIMIT 1;
  IF NEW.revision <> COALESCE(previous_row.revision, 0) + 1 THEN RAISE EXCEPTION 'Invalid monthly input revision.'; END IF;
  SELECT EXISTS (SELECT 1 FROM monthly_roi_events WHERE closing_id = NEW.closing_id AND event_type = 'FINALIZED') INTO is_finalized;
  IF (NEW.event_type IN ('FINALIZED', 'REVISED') AND is_finalized) OR
     (NEW.event_type = 'CORRECTED' AND NOT is_finalized) THEN
    RAISE EXCEPTION 'Invalid monthly input transition.';
  END IF;
  IF NEW.event_type = 'FINALIZED' AND
    (NEW.input_kind <> COALESCE(previous_row.input_kind, initial_row.input_kind) OR
     NEW.value_scaled <> COALESCE(previous_row.value_scaled, initial_row.value_scaled)) THEN
    RAISE EXCEPTION 'Finalized value must match the current preview.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER monthly_roi_event_valid BEFORE INSERT ON "monthly_roi_events"
  FOR EACH ROW EXECUTE FUNCTION validate_monthly_roi_event();