-- Online plan payments (docs/superpowers/specs/2026-12-23-online-plan-payments-design.md).
-- Enum values in their own migration: the next migration's CHECK constraint uses 'ONLINE'.
ALTER TYPE "PaymentMethod" ADD VALUE 'ONLINE';
ALTER TYPE "NotificationType" ADD VALUE 'ONLINE_PAYMENT_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE 'ONLINE_PAYMENT_ATTENTION';
CREATE TYPE "OnlinePurchaseStatus" AS ENUM ('CREATED', 'PAID', 'FAILED', 'EXPIRED');
