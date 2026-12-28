ALTER TABLE "riot_account" ADD COLUMN "soloLP" integer;--> statement-breakpoint
ALTER TABLE "riot_account" ADD COLUMN "flexLP" integer;--> statement-breakpoint
ALTER TABLE "riot_account" ADD COLUMN "ranked5Tier" text;--> statement-breakpoint
ALTER TABLE "riot_account" ADD COLUMN "ranked5Division" text;--> statement-breakpoint
ALTER TABLE "riot_account" ADD COLUMN "ranked5LP" integer;--> statement-breakpoint
ALTER TABLE "riot_account" ADD CONSTRAINT "riot_account_ranked5Tier_check" CHECK ("riot_account"."ranked5Tier" in ('IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'));--> statement-breakpoint
ALTER TABLE "riot_account" ADD CONSTRAINT "riot_account_ranked5Division_check" CHECK ("riot_account"."ranked5Division" in ('I', 'II', 'III', 'IV'));