CREATE TABLE "enemy_player" (
	"id" text PRIMARY KEY NOT NULL,
	"matchId" text NOT NULL,
	"position" text,
	"kind" text DEFAULT 'player' NOT NULL,
	"gameName" text,
	"tagLine" text,
	"ignored" boolean DEFAULT false NOT NULL,
	CONSTRAINT "enemy_player_position_check" CHECK ("enemy_player"."position" in ('TOP', 'JGL', 'MID', 'ADC', 'SUP')),
	CONSTRAINT "enemy_player_kind_check" CHECK ("enemy_player"."kind" in ('player', 'sub', 'coach')),
	CONSTRAINT "enemy_player_coach_no_position_check" CHECK ("enemy_player"."kind" <> 'coach' or "enemy_player"."position" is null),
	CONSTRAINT "enemy_player_player_needs_account_check" CHECK ("enemy_player"."kind" = 'coach' or ("enemy_player"."gameName" is not null and "enemy_player"."tagLine" is not null))
);
--> statement-breakpoint
CREATE TABLE "match_game" (
	"id" text PRIMARY KEY NOT NULL,
	"matchId" text NOT NULL,
	"idx" integer NOT NULL,
	"result" text,
	"side" text,
	"vodUrl" text,
	"vodNote" text,
	"riotMatchId" text,
	"resultSource" text DEFAULT 'manual' NOT NULL,
	"recordedBy" text,
	"recordedAt" timestamp with time zone,
	CONSTRAINT "match_game_matchId_idx_idx" UNIQUE("matchId","idx"),
	CONSTRAINT "match_game_result_check" CHECK ("match_game"."result" in ('win', 'loss')),
	CONSTRAINT "match_game_side_check" CHECK ("match_game"."side" in ('blue', 'red')),
	CONSTRAINT "match_game_resultSource_check" CHECK ("match_game"."resultSource" in ('manual', 'riot'))
);
--> statement-breakpoint
CREATE TABLE "matchday" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"opponentId" text NOT NULL,
	"type" text NOT NULL,
	"typeLabel" text,
	"playDate" date NOT NULL,
	"startMinute" integer NOT NULL,
	"bestOf" integer NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"multisearchUrl" text,
	"draftUrl" text,
	"note" text,
	"createdBy" text,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	CONSTRAINT "matchday_type_check" CHECK ("matchday"."type" in ('scrim', 'ace_league', 'prime_league', 'other')),
	CONSTRAINT "matchday_status_check" CHECK ("matchday"."status" in ('scheduled', 'played', 'archived')),
	CONSTRAINT "matchday_startMinute_check" CHECK ("matchday"."startMinute" >= 0 and "matchday"."startMinute" <= 1440),
	CONSTRAINT "matchday_bestOf_check" CHECK ("matchday"."bestOf" in (1, 2, 3, 4, 5, 7)),
	CONSTRAINT "matchday_other_needs_label_check" CHECK ("matchday"."type" <> 'other' or "matchday"."typeLabel" is not null)
);
--> statement-breakpoint
CREATE TABLE "opponent" (
	"id" text PRIMARY KEY NOT NULL,
	"teamId" text NOT NULL,
	"name" text NOT NULL,
	"note" text,
	"createdAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enemy_player" ADD CONSTRAINT "enemy_player_matchId_matchday_id_fk" FOREIGN KEY ("matchId") REFERENCES "public"."matchday"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game" ADD CONSTRAINT "match_game_matchId_matchday_id_fk" FOREIGN KEY ("matchId") REFERENCES "public"."matchday"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_game" ADD CONSTRAINT "match_game_recordedBy_user_id_fk" FOREIGN KEY ("recordedBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matchday" ADD CONSTRAINT "matchday_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matchday" ADD CONSTRAINT "matchday_opponentId_opponent_id_fk" FOREIGN KEY ("opponentId") REFERENCES "public"."opponent"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matchday" ADD CONSTRAINT "matchday_createdBy_user_id_fk" FOREIGN KEY ("createdBy") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opponent" ADD CONSTRAINT "opponent_teamId_team_id_fk" FOREIGN KEY ("teamId") REFERENCES "public"."team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "matchday_teamId_playDate_idx" ON "matchday" USING btree ("teamId","playDate");--> statement-breakpoint
CREATE UNIQUE INDEX "opponent_teamId_name_lower_idx" ON "opponent" USING btree ("teamId",lower("name"));