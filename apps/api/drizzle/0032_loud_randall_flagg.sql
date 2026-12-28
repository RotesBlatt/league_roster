CREATE TABLE "rank_history" (
	"id" text PRIMARY KEY NOT NULL,
	"riotAccountId" text NOT NULL,
	"queue" text NOT NULL,
	"tier" text,
	"division" text,
	"lp" integer,
	"recordedAt" timestamp with time zone NOT NULL,
	CONSTRAINT "rank_history_queue_check" CHECK ("rank_history"."queue" in ('solo', 'flex', 'ranked5')),
	CONSTRAINT "rank_history_tier_check" CHECK ("rank_history"."tier" in ('IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER')),
	CONSTRAINT "rank_history_division_check" CHECK ("rank_history"."division" in ('I', 'II', 'III', 'IV'))
);
--> statement-breakpoint
ALTER TABLE "rank_history" ADD CONSTRAINT "rank_history_riotAccountId_riot_account_id_fk" FOREIGN KEY ("riotAccountId") REFERENCES "public"."riot_account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rank_history_riotAccountId_queue_recordedAt_idx" ON "rank_history" USING btree ("riotAccountId","queue","recordedAt" DESC NULLS LAST);