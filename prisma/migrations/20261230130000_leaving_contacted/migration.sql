-- Analytics → Likely to leave: "Mark contacted" (who reached out about missed visits, and when).

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "leavingContactedAt" TIMESTAMPTZ(3),
ADD COLUMN     "leavingContactedById" TEXT;
