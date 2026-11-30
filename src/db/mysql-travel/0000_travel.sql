CREATE TABLE service_requests (
  id varchar(128) PRIMARY KEY,
  reference varchar(128) NOT NULL UNIQUE,
  user_id varchar(128) NOT NULL,
  module_key varchar(32) NOT NULL DEFAULT 'travel',
  service_type varchar(64) NOT NULL,
  subject varchar(160) NOT NULL,
  trip_details json,
  client_summary text,
  status varchar(32) NOT NULL DEFAULT 'SUBMITTED',
  assigned_to_id varchar(128),
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT request_module_check CHECK (module_key = 'travel'),
  CONSTRAINT request_type_check CHECK (service_type IN ('FLIGHT_SEARCH', 'CORPORATE_TRAVEL', 'GROUP_TRAVEL', 'ITINERARY_ASSISTANCE', 'BOOKING_MODIFICATION', 'CANCELLATION', 'BUSINESS_OPERATIONS')),
  CONSTRAINT request_status_check CHECK (status IN ('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT request_subject_check CHECK (CHAR_LENGTH(subject) BETWEEN 3 AND 160),
  CONSTRAINT request_summary_check CHECK (client_summary IS NULL OR CHAR_LENGTH(client_summary) <= 4000),
  CONSTRAINT request_assignee_check CHECK (assigned_to_id IS NULL OR assigned_to_id <> user_id),
  INDEX request_user_created_idx (user_id, created_at),
  INDEX request_status_created_idx (status, created_at),
  INDEX request_assignee_status_idx (assigned_to_id, status)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE service_request_events (
  id varchar(128) PRIMARY KEY,
  service_request_id varchar(128) NOT NULL,
  event_type varchar(32) NOT NULL,
  visibility varchar(16) NOT NULL DEFAULT 'CLIENT',
  actor_user_id varchar(128),
  from_status varchar(32),
  to_status varchar(32),
  message text NOT NULL,
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CONSTRAINT event_request_fk FOREIGN KEY (service_request_id) REFERENCES service_requests(id) ON DELETE RESTRICT,
  CONSTRAINT event_type_check CHECK (event_type IN ('REQUEST_SUBMITTED', 'CLIENT_MESSAGE', 'STATUS_UPDATED', 'ASSIGNED', 'INTERNAL_NOTE', 'OUTCOME_RECORDED')),
  CONSTRAINT event_visibility_check CHECK (visibility IN ('CLIENT', 'INTERNAL')),
  CONSTRAINT event_message_check CHECK (CHAR_LENGTH(message) BETWEEN 1 AND 4000),
  CONSTRAINT event_status_pair_check CHECK ((from_status IS NULL AND to_status IS NULL) OR (from_status IS NOT NULL AND to_status IS NOT NULL)),
  CONSTRAINT event_from_status_check CHECK (from_status IS NULL OR from_status IN ('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  CONSTRAINT event_to_status_check CHECK (to_status IS NULL OR to_status IN ('SUBMITTED', 'UNDER_REVIEW', 'AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  INDEX event_history_idx (service_request_id, created_at)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE travel_audit_logs (
  id varchar(128) PRIMARY KEY,
  actor_user_id varchar(128),
  action varchar(128) NOT NULL,
  target_type varchar(128) NOT NULL,
  target_id varchar(128) NOT NULL,
  metadata json,
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX audit_actor_created_idx (actor_user_id, created_at),
  INDEX audit_target_idx (target_type, target_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

DELIMITER //
CREATE TRIGGER travel_request_insert_guard BEFORE INSERT ON service_requests FOR EACH ROW
BEGIN
  IF NEW.status <> 'SUBMITTED' OR NEW.module_key <> 'travel' OR NEW.assigned_to_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Service requests must begin as unassigned travel enquiries.';
  END IF;
END//

CREATE TRIGGER travel_request_update_guard BEFORE UPDATE ON service_requests FOR EACH ROW
BEGIN
  IF NOT (NEW.user_id <=> OLD.user_id)
    OR NOT (NEW.reference <=> OLD.reference)
    OR NOT (NEW.module_key <=> OLD.module_key)
    OR NOT (NEW.service_type <=> OLD.service_type)
    OR NOT (NEW.subject <=> OLD.subject)
    OR NOT (NEW.trip_details <=> OLD.trip_details) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Submitted request identity and requirements are immutable.';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status = 'SUBMITTED' AND NEW.status IN ('UNDER_REVIEW', 'CANCELLED'))
    OR (OLD.status = 'UNDER_REVIEW' AND NEW.status IN ('AWAITING_CLIENT_INFORMATION', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))
    OR (OLD.status = 'AWAITING_CLIENT_INFORMATION' AND NEW.status IN ('UNDER_REVIEW', 'IN_PROGRESS', 'CANCELLED'))
    OR (OLD.status = 'IN_PROGRESS' AND NEW.status IN ('AWAITING_CLIENT_INFORMATION', 'COMPLETED', 'CANCELLED'))
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid service request status transition.';
  END IF;
END//

CREATE TRIGGER travel_event_update_guard BEFORE UPDATE ON service_request_events FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Service request history is immutable.';
END//
CREATE TRIGGER travel_event_delete_guard BEFORE DELETE ON service_request_events FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Service request history is immutable.';
END//
CREATE TRIGGER travel_audit_update_guard BEFORE UPDATE ON travel_audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Audit history is immutable.';
END//
CREATE TRIGGER travel_audit_delete_guard BEFORE DELETE ON travel_audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Audit history is immutable.';
END//
DELIMITER ;
