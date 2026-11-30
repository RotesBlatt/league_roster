CREATE TABLE "match_raw" (
	"matchId" text PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"payloadVersion" integer DEFAULT 1 NOT NULL,
	"fetchedAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_raw" ADD CONSTRAINT "match_raw_matchId_match_id_fk" FOREIGN KEY ("matchId") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;