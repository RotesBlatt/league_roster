CREATE TABLE "tournament_code" (
	"code" text PRIMARY KEY NOT NULL,
	"tournamentId" text NOT NULL,
	"platformId" text NOT NULL,
	"lastCheckedAt" timestamp with time zone,
	"lastGameId" integer
);
--> statement-breakpoint
CREATE TABLE "tournament_game" (
	"tournamentId" text NOT NULL,
	"matchId" text NOT NULL,
	"tournamentCode" text NOT NULL,
	CONSTRAINT "tournament_game_tournamentId_matchId_pk" PRIMARY KEY("tournamentId","matchId")
);
--> statement-breakpoint
CREATE TABLE "tournament" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"providerId" integer NOT NULL,
	"riotTournamentId" integer NOT NULL,
	"name" text NOT NULL,
	"platformId" text NOT NULL,
	"kind" text NOT NULL,
	"createdBy" text,
	"createdAt" timestamp with time zone NOT NULL,
	CONSTRAINT "tournament_riot_idx" UNIQUE("providerId","riotTournamentId"),
	CONSTRAINT "tournament_kind_check" CHECK ("tournament"."kind" in ('tournament', 'scrim', 'practice'))
);
--> statement-breakpoint
ALTER TABLE "tournament_code" ADD CONSTRAINT "tournament_code_tournamentId_tournament_id_fk" FOREIGN KEY ("tournamentId") REFERENCES "public"."tournament"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_game" ADD CONSTRAINT "tournament_game_tournamentId_tournament_id_fk" FOREIGN KEY ("tournamentId") REFERENCES "public"."tournament"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_game" ADD CONSTRAINT "tournament_game_matchId_match_id_fk" FOREIGN KEY ("matchId") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_game" ADD CONSTRAINT "tournament_game_tournamentCode_tournament_code_code_fk" FOREIGN KEY ("tournamentCode") REFERENCES "public"."tournament_code"("code") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament" ADD CONSTRAINT "tournament_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament" ADD CONSTRAINT "tournament_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tournament_code_tournamentId_idx" ON "tournament_code" USING btree ("tournamentId");--> statement-breakpoint
CREATE INDEX "tournament_game_matchId_idx" ON "tournament_game" USING btree ("matchId");--> statement-breakpoint
CREATE INDEX "tournament_teamId_idx" ON "tournament" USING btree ("teamId");