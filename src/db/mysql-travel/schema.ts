import { datetime, index, json, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";
import type { ServiceRequestStatus } from "@/lib/service-request";

const id = (name: string) => varchar(name, { length: 128 });
const time = (name: string) => datetime(name, { fsp: 6, mode: "date" });

export const travelRequests = mysqlTable("service_requests", {
  id: id("id").primaryKey(),
  reference: id("reference").notNull(),
  userId: id("user_id").notNull(),
  moduleKey: varchar("module_key", { length: 32 }).notNull(),
  serviceType: varchar("service_type", { length: 64 }).notNull(),
  subject: varchar("subject", { length: 160 }).notNull(),
  tripDetails: json("trip_details").$type<{
    tripType?: "ONE_WAY" | "ROUND_TRIP" | "MULTI_CITY";
    passengers?: number;
    cabinClass?: "ECONOMY" | "PREMIUM_ECONOMY" | "BUSINESS" | "FIRST";
    legs?: Array<{ origin: string; destination: string; date: string }>;
  }>(),
  clientSummary: text("client_summary"),
  status: varchar("status", { length: 32 }).$type<ServiceRequestStatus>().notNull(),
  assignedToId: id("assigned_to_id"),
  createdAt: time("created_at").notNull(),
  updatedAt: time("updated_at").notNull(),
}, (table) => [
  index("request_user_created_idx").on(table.userId, table.createdAt),
]);

export const travelEvents = mysqlTable("service_request_events", {
  id: id("id").primaryKey(),
  serviceRequestId: id("service_request_id").notNull(),
  eventType: varchar("event_type", { length: 32 }).notNull(),
  visibility: varchar("visibility", { length: 16 }).$type<"CLIENT" | "INTERNAL">().notNull(),
  actorUserId: id("actor_user_id"),
  fromStatus: varchar("from_status", { length: 32 }).$type<ServiceRequestStatus>(),
  toStatus: varchar("to_status", { length: 32 }).$type<ServiceRequestStatus>(),
  message: text("message").notNull(),
  createdAt: time("created_at").notNull(),
});

export const travelAudit = mysqlTable("travel_audit_logs", {
  id: id("id").primaryKey(),
  actorUserId: id("actor_user_id"),
  action: varchar("action", { length: 128 }).notNull(),
  targetType: varchar("target_type", { length: 128 }).notNull(),
  targetId: id("target_id").notNull(),
  metadata: json("metadata").$type<Record<string, string | number | boolean>>(),
  createdAt: time("created_at").notNull(),
});
