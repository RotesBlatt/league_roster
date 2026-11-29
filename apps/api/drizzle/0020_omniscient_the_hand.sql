ALTER TABLE "riot_account" DROP CONSTRAINT "riot_account_userId_riot_id_idx";--> statement-breakpoint
ALTER TABLE "riot_account" ADD COLUMN "archivedAt" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "riot_account_userId_riot_id_idx" ON "riot_account" USING btree ("userId","gameName","tagLine") WHERE "riot_account"."archivedAt" is null;