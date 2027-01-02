-- Expenses and profit (docs/superpowers/plans/2027-01-02-expenses.md).
-- New enum values on their own, so the next migration can use them.

-- CreateEnum
CREATE TYPE "ExpenseMethod" AS ENUM ('CASH', 'UPI', 'CARD', 'BANK');

-- CreateEnum
CREATE TYPE "ExpensePaidFrom" AS ENUM ('CASH_DRAWER', 'GYM_BANK', 'OWNER');

-- CreateEnum
CREATE TYPE "ExpenseCountsAs" AS ENUM ('RUNNING', 'BIG_PURCHASE');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('APPROVED', 'PENDING', 'DECLINED');

-- CreateEnum
CREATE TYPE "BillFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "BillDueStatus" AS ENUM ('OPEN', 'PAID', 'SKIPPED');

-- AlterEnum

ALTER TYPE "NotificationType" ADD VALUE 'EXPENSE_APPROVAL';
ALTER TYPE "NotificationType" ADD VALUE 'BILL_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'BUDGET_NEAR';

-- AlterEnum
ALTER TYPE "FileKind" ADD VALUE 'EXPENSE_RECEIPT';

