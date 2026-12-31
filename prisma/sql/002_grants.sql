-- Least-privilege grants for the app role. Run after every migration (npm run db:grants).
-- Migrations recreate tables, so grants are (re)applied here rather than inside migrations.

GRANT USAGE ON SCHEMA "gym-admin-portal" TO gym_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "gym-admin-portal" TO gym_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "gym-admin-portal" TO gym_app;

-- Migration bookkeeping is owner-only.
REVOKE ALL ON "gym-admin-portal"."_prisma_migrations" FROM gym_app;

-- Append-only: audit trails and subscription history can never be edited or deleted by the app.
REVOKE UPDATE, DELETE ON
  "gym-admin-portal"."AuditLog",
  "gym-admin-portal"."PlatformAuditLog",
  "gym-admin-portal"."SubscriptionHistory"
FROM gym_app;

-- Records of money and attendance are immutable: corrections are new entries.
REVOKE UPDATE, DELETE ON
  "gym-admin-portal"."Refund",
  "gym-admin-portal"."CheckIn"
FROM gym_app;

-- Soft delete only (deletedAt) — or never deleted from the app at all.
REVOKE DELETE ON
  "gym-admin-portal"."Member",
  "gym-admin-portal"."MembershipPlan",
  "gym-admin-portal"."Payment",
  "gym-admin-portal"."Invoice",
  "gym-admin-portal"."Refund",
  "gym-admin-portal"."Gym",
  "gym-admin-portal"."GymSubscription",
  "gym-admin-portal"."PlatformPlan",
  "gym-admin-portal"."User"
FROM gym_app;

-- Reachable only through SECURITY DEFINER functions.
REVOKE ALL ON
  "gym-admin-portal"."PasswordResetToken",
  "gym-admin-portal"."RateLimitBucket",
  "gym-admin-portal"."MobileRefreshToken",
  "gym-admin-portal"."LoginOtp"
FROM gym_app;

-- Mobile device sessions are created only by mobile_session_start(); users may read and revoke
-- their own (RLS), never insert or delete them directly.
REVOKE INSERT, DELETE ON "gym-admin-portal"."MobileDeviceSession" FROM gym_app;

-- Member app accounts are disabled, never deleted (the audit trail refers to them).
REVOKE DELETE ON "gym-admin-portal"."MemberAccount" FROM gym_app;

-- Personal training sessions are cancelled (status), never deleted.
REVOKE DELETE ON "gym-admin-portal"."TrainingSession" FROM gym_app;

-- Ended PT assignments are history: written once, never edited or deleted by the app.
REVOKE UPDATE, DELETE ON "gym-admin-portal"."PtAssignmentHistory" FROM gym_app;

-- PT packages are archived, and sold packages cancelled, never deleted (invoices point at them).
REVOKE DELETE ON "gym-admin-portal"."PtPackage", "gym-admin-portal"."PtPackagePurchase" FROM gym_app;

-- Push deliveries are written and read only by the push job (owner role).
REVOKE ALL ON "gym-admin-portal"."PushDelivery" FROM gym_app;

-- Announcements are never edited after publishing; deletion requests are never deleted.
REVOKE UPDATE ON "gym-admin-portal"."Announcement" FROM gym_app;
REVOKE DELETE ON "gym-admin-portal"."AccountDeletionRequest" FROM gym_app;

-- Live session attendance is written only by app_record_live_event() (the LiveKit webhook).
REVOKE INSERT, UPDATE, DELETE ON "gym-admin-portal"."LiveAttendance" FROM gym_app;

-- Trial requests are created and completed only through trial_request_create() and
-- signup_create_gym(); platform admins review them (update). Never deleted.
REVOKE INSERT, DELETE ON "gym-admin-portal"."TrialRequest" FROM gym_app;

-- Biometric devices are switched off, never deleted (punches point at them). Punches and device
-- commands are the record of what a device sent and was told.
REVOKE DELETE ON
  "gym-admin-portal"."AccessDevice",
  "gym-admin-portal"."DevicePunch",
  "gym-admin-portal"."DeviceCommand"
FROM gym_app;

-- Meta connect (docs/MARKETING_META.md): webhook events are written only by the app_meta_* functions
-- and the jobs worker, stage events only by the Lead trigger and the jobs worker. Deletion
-- requests are reached only through app_meta_deletion_record() / _lookup().
REVOKE INSERT, UPDATE, DELETE ON "gym-admin-portal"."MetaWebhookEvent", "gym-admin-portal"."MetaConversionEvent" FROM gym_app;
REVOKE ALL ON "gym-admin-portal"."MetaDeletionRequest" FROM gym_app;

-- WhatsApp (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md): webhook notices are
-- written only by app_wa_webhook_store() and processed by the jobs worker.
REVOKE INSERT, UPDATE, DELETE ON "gym-admin-portal"."WhatsAppWebhookEvent" FROM gym_app;

-- GymPilot Studio: the shared catalogue is read-only to the app (the import script runs as owner);
-- play records are append-only.
REVOKE INSERT, UPDATE, DELETE ON "gym-admin-portal"."StudioClip" FROM gym_app;
REVOKE UPDATE, DELETE ON "gym-admin-portal"."StudioPlay" FROM gym_app;

-- Guest passes are written only by app_guest_pass_create() (and deleted with their lead);
-- freeze requests are cancelled or decided, never deleted.
REVOKE INSERT, UPDATE, DELETE ON "gym-admin-portal"."GuestPass" FROM gym_app;
REVOKE DELETE ON "gym-admin-portal"."FreezeRequest" FROM gym_app;

-- Plan offers are archived, never deleted; extra time added to a membership is history.
REVOKE DELETE ON "gym-admin-portal"."PlanOffer" FROM gym_app;
REVOKE UPDATE, DELETE ON "gym-admin-portal"."MembershipExtension" FROM gym_app;
