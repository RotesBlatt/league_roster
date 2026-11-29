ALTER TABLE "tournament" DROP CONSTRAINT "tournament_riot_idx";--> statement-breakpoint
ALTER TABLE "tournament" ALTER COLUMN "providerId" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament" ALTER COLUMN "riotTournamentId" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_riot_idx" ON "tournament" USING btree ("providerId","riotTournamentId") WHERE "tournament"."providerId" is not null and "tournament"."riotTournamentId" is not null;