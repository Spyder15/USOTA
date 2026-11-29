CREATE TABLE "rateLimit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"lastRequest" bigint NOT NULL
);--> statement-breakpoint
ALTER TABLE "rateLimit" ADD CONSTRAINT "rateLimit_key_unique" UNIQUE("key");
