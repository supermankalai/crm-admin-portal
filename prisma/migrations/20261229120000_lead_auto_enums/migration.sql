-- Lead follow-ups part 2 (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md): enums first,
-- so the next migration can use the new values.
ALTER TYPE "WaKind" ADD VALUE 'LEAD_FIRST';
ALTER TYPE "WaKind" ADD VALUE 'LEAD_REMINDER_1';
ALTER TYPE "WaKind" ADD VALUE 'LEAD_REMINDER_2';
ALTER TYPE "WaKind" ADD VALUE 'TRIAL_BOOKED';
ALTER TYPE "WaKind" ADD VALUE 'TRIAL_TOMORROW';
ALTER TYPE "WaKind" ADD VALUE 'TRIAL_AFTER';
ALTER TYPE "WaKind" ADD VALUE 'TRIAL_MISSED';

ALTER TYPE "LeadActivityKind" ADD VALUE 'WHATSAPP_AUTO';
ALTER TYPE "LeadActivityKind" ADD VALUE 'WHATSAPP_REPLY';
ALTER TYPE "LeadActivityKind" ADD VALUE 'AUTO_STOPPED';

ALTER TYPE "WaConsentSource" ADD VALUE 'META_FORM';

CREATE TYPE "LeadAutoStatus" AS ENUM ('RUNNING', 'STOPPED', 'FINISHED');
