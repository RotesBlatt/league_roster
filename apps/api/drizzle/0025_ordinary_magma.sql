CREATE TABLE "match_backfill_account" (
	"teamId" text NOT NULL,
	"riotAccountId" text NOT NULL,
	"doneAt" timestamp with time zone,
	"lastAttemptAt" timestamp with time zone,
	"lastError" text,
	CONSTRAINT "match_backfill_account_teamId_riotAccountId_pk" PRIMARY KEY("teamId","riotAccountId")
);
--> statement-breakpoint
CREATE TABLE "match_backfill" (
	"teamId" text PRIMARY KEY NOT NULL,
	"games" integer NOT NULL,
	"requestedBy" text,
	"requestedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"requestsSpent" integer DEFAULT 0 NOT NULL,
	"gamesStored" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "match_backfill_games_check" CHECK ("match_backfill"."games" in (20, 50, 100))
);
--> statement-breakpoint
ALTER TABLE "match_backfill_account" ADD CONSTRAINT "match_backfill_account_teamId_match_backfill_teamId_fk" FOREIGN KEY ("teamId") REFERENCES "public"."match_backfill"("teamId") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_backfill_account" ADD CONSTRAINT "match_backfill_account_riotAccountId_riot_account_id_fk" FOREIGN KEY ("riotAccountId") REFERENCES "public"."riot_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_backfill" ADD CONSTRAINT "match_backfill_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_backfill" ADD CONSTRAINT "match_backfill_requestedBy_user_id_fk" FOREIGN KEY ("requestedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_backfill_account_riotAccountId_idx" ON "match_backfill_account" USING btree ("riotAccountId");