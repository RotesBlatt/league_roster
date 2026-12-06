DROP INDEX "opponent_teamId_name_lower_idx";
--> statement-breakpoint
-- The old index is gone first: it folded case only, so trimming " Anes " to "Anes" would collide with
-- "anes" under it before the merge could happen. Fold, merge, then put the constraint back stricter
-- than it was. The oldest row survives and every losing matchday is repointed at it, so no fixture
-- loses its opponent.
UPDATE "opponent" SET "name" = btrim("name", E' \t\n\r');
--> statement-breakpoint
-- Data-modifying CTEs run to completion whether or not the main query reads them, so `repointed`
-- commits before the DELETE and the `matchday` FK (on delete restrict) never sees a dangling id.
WITH "ranked" AS (
  SELECT "id",
         first_value("id") OVER "w" AS "keeper",
         row_number() OVER "w" AS "rank"
  FROM "opponent"
  WINDOW "w" AS (
    PARTITION BY "teamId", lower(btrim("name", E' \t\n\r'))
    ORDER BY "createdAt", "id"
  )
), "repointed" AS (
  UPDATE "matchday" SET "opponentId" = "ranked"."keeper"
  FROM "ranked"
  WHERE "matchday"."opponentId" = "ranked"."id" AND "ranked"."rank" > 1
  RETURNING 1
)
DELETE FROM "opponent"
WHERE "id" IN (SELECT "id" FROM "ranked" WHERE "rank" > 1);--> statement-breakpoint
CREATE UNIQUE INDEX "opponent_teamId_name_lower_idx" ON "opponent" USING btree ("teamId",lower(btrim("name", E' \t\n\r')));