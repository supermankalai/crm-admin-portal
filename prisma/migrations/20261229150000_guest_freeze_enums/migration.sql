-- Guest passes, referrals and freeze requests (docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md).
-- New enum values on their own, so the next migration can use them.

CREATE TYPE "FreezeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED');
CREATE TYPE "FreezeReason" AS ENUM ('TRAVEL', 'MEDICAL', 'WORK', 'OTHER');

ALTER TYPE "NotificationType" ADD VALUE 'FREEZE_REQUEST';
ALTER TYPE "NotificationType" ADD VALUE 'FREEZE_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE 'FREEZE_DECLINED';
ALTER TYPE "NotificationType" ADD VALUE 'REFERRAL_REWARD';

ALTER TYPE "WaConsentSource" ADD VALUE 'GUEST_PASS';
