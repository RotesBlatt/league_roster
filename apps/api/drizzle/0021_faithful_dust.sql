CREATE TABLE "match_refresh" (
	"teamId" text PRIMARY KEY NOT NULL,
	"lastManualRefreshAt" timestamp with time zone NOT NULL,
	"lastManualRefreshBy" text,
	"lastOutcome" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_refresh" ADD CONSTRAINT "match_refresh_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_refresh" ADD CONSTRAINT "match_refresh_lastManualRefreshBy_user_id_fk" FOREIGN KEY ("lastManualRefreshBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;