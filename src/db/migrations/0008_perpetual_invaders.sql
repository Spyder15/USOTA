CREATE TYPE "public"."service_request_status" AS ENUM('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."service_request_visibility" AS ENUM('CLIENT', 'INTERNAL');--> statement-breakpoint
CREATE TABLE "service_request_events" (
	"id" text PRIMARY KEY NOT NULL,
	"service_request_id" text NOT NULL,
	"event_type" text NOT NULL,
	"visibility" "service_request_visibility" DEFAULT 'CLIENT' NOT NULL,
	"actor_user_id" text,
	"from_status" "service_request_status",
	"to_status" "service_request_status",
	"message" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_request_event_type_valid" CHECK ("service_request_events"."event_type" in ('REQUEST_SUBMITTED', 'CLIENT_MESSAGE', 'STATUS_UPDATED', 'ASSIGNED', 'INTERNAL_NOTE', 'OUTCOME_RECORDED')),
	CONSTRAINT "service_request_event_message_length" CHECK (length("service_request_events"."message") between 1 and 4000),
	CONSTRAINT "service_request_event_status_pair" CHECK (("service_request_events"."from_status" IS NULL AND "service_request_events"."to_status" IS NULL) OR ("service_request_events"."from_status" IS NOT NULL AND "service_request_events"."to_status" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "service_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"reference" text NOT NULL,
	"user_id" text NOT NULL,
	"module_key" text DEFAULT 'travel' NOT NULL,
	"service_type" text NOT NULL,
	"subject" text NOT NULL,
	"trip_details" jsonb,
	"client_summary" text,
	"status" "service_request_status" DEFAULT 'SUBMITTED' NOT NULL,
	"assigned_to_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_requests_reference_unique" UNIQUE("reference"),
	CONSTRAINT "service_request_module_travel_only" CHECK ("service_requests"."module_key" = 'travel'),
	CONSTRAINT "service_request_type_valid" CHECK ("service_requests"."service_type" in ('FLIGHT_SEARCH', 'CORPORATE_TRAVEL', 'GROUP_TRAVEL', 'ITINERARY_ASSISTANCE', 'BOOKING_MODIFICATION', 'CANCELLATION', 'BUSINESS_OPERATIONS')),
	CONSTRAINT "service_request_subject_length" CHECK (length("service_requests"."subject") between 3 and 160),
	CONSTRAINT "service_request_assignee_role" CHECK ("service_requests"."assigned_to_id" IS NULL OR "service_requests"."assigned_to_id" <> "service_requests"."user_id")
);
--> statement-breakpoint
ALTER TABLE "user" DROP CONSTRAINT "user_role_valid";--> statement-breakpoint
ALTER TABLE "service_request_events" ADD CONSTRAINT "service_request_events_service_request_id_service_requests_id_fk" FOREIGN KEY ("service_request_id") REFERENCES "public"."service_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_request_events" ADD CONSTRAINT "service_request_events_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_assigned_to_id_user_id_fk" FOREIGN KEY ("assigned_to_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_request_events_history_idx" ON "service_request_events" USING btree ("service_request_id","created_at");--> statement-breakpoint
CREATE INDEX "service_requests_user_created_idx" ON "service_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "service_requests_status_created_idx" ON "service_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "service_requests_assignee_status_idx" ON "service_requests" USING btree ("assigned_to_id","status");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_role_valid" CHECK ("user"."role" in ('user', 'admin', 'operations'));
--> statement-breakpoint
ALTER TABLE "service_requests" ADD CONSTRAINT "service_request_client_summary_length"
  CHECK ("client_summary" IS NULL OR length("client_summary") <= 4000);
--> statement-breakpoint
CREATE FUNCTION reject_immutable_service_request_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Service request history is immutable.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER service_request_events_immutable
  BEFORE UPDATE OR DELETE ON "service_request_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_service_request_event();
--> statement-breakpoint
CREATE FUNCTION guard_service_request_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'SUBMITTED'
      OR NEW.module_key <> 'travel'
      OR NEW.assigned_to_id IS NOT NULL
    THEN
      RAISE EXCEPTION 'Service requests must begin as unassigned travel enquiries.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.reference IS DISTINCT FROM OLD.reference
    OR NEW.module_key IS DISTINCT FROM OLD.module_key
    OR NEW.service_type IS DISTINCT FROM OLD.service_type
    OR NEW.subject IS DISTINCT FROM OLD.subject
    OR NEW.trip_details IS DISTINCT FROM OLD.trip_details
  THEN
    RAISE EXCEPTION 'Service request identity and submitted requirements are immutable.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'SUBMITTED' AND NEW.status IN ('UNDER_REVIEW', 'CANCELLED'))
    OR (OLD.status = 'UNDER_REVIEW' AND NEW.status IN ('AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))
    OR (OLD.status = 'AWAITING_CLIENT_INFORMATION' AND NEW.status IN ('UNDER_REVIEW', 'IN_PROGRESS', 'CANCELLED'))
    OR (OLD.status = 'IN_PROGRESS' AND NEW.status IN ('AWAITING_CLIENT_INFORMATION', 'COMPLETED', 'CANCELLED'))
  ) THEN
    RAISE EXCEPTION 'Invalid service request status transition: % to %.', OLD.status, NEW.status;
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER service_requests_state_guard
  BEFORE INSERT OR UPDATE ON "service_requests"
  FOR EACH ROW EXECUTE FUNCTION guard_service_request_state();