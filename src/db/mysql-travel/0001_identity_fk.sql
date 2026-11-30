ALTER TABLE service_requests
  ADD CONSTRAINT travel_request_owner_fk FOREIGN KEY (user_id) REFERENCES `user` (id) ON DELETE RESTRICT,
  ADD CONSTRAINT travel_request_assignee_fk FOREIGN KEY (assigned_to_id) REFERENCES `user` (id) ON DELETE RESTRICT;
ALTER TABLE service_request_events
  ADD CONSTRAINT travel_event_actor_fk FOREIGN KEY (actor_user_id) REFERENCES `user` (id) ON DELETE RESTRICT;
ALTER TABLE travel_audit_logs
  ADD CONSTRAINT travel_audit_actor_fk FOREIGN KEY (actor_user_id) REFERENCES `user` (id) ON DELETE RESTRICT;
