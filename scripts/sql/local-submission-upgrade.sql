-- Additive upgrade for existing rehearsal databases. Preserve every old row.
-- Creating the unique index fails safely if conflicting non-null references
-- already exist; never delete a submission to make the index succeed.
BEGIN;
-- A new/empty schema is created by the following Prisma db push. There are no
-- existing submissions to upgrade until the Ballot table exists.
DO $$
BEGIN
IF to_regclass('"Ballot"') IS NOT NULL THEN
ALTER TABLE "Ballot" ADD COLUMN IF NOT EXISTS "clientRequestIdHash" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Ballot_pollId_clientRequestIdHash_key"
  ON "Ballot"("pollId", "clientRequestIdHash");

CREATE TABLE IF NOT EXISTS "LocalHelpRequest" (
  "id" TEXT NOT NULL,
  "questionRef" TEXT,
  "questionVersion" INTEGER,
  "questionBodyHash" TEXT,
  "reasonCode" TEXT NOT NULL,
  "capabilityHash" TEXT NOT NULL,
  "filedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" TEXT NOT NULL DEFAULT 'Recorded',
  CONSTRAINT "LocalHelpRequest_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "LocalHelpRequest" ADD COLUMN IF NOT EXISTS "questionVersion" INTEGER;
ALTER TABLE "LocalHelpRequest" ADD COLUMN IF NOT EXISTS "questionBodyHash" TEXT;
END IF;
IF to_regclass('"QuestionSubmission"') IS NOT NULL THEN
ALTER TABLE "QuestionSubmission" ADD COLUMN IF NOT EXISTS "originalQuestionId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "QuestionSubmission_originalQuestionId_key"
  ON "QuestionSubmission"("originalQuestionId");
END IF;
END $$;
COMMIT;
