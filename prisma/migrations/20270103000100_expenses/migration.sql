-- Expenses and profit (docs/superpowers/plans/2027-01-02-expenses.md): categories, vendors, expenses,
-- repeating bills and their dues, and per-gym rules. Staff only: members never read these tables.

-- CreateTable
CREATE TABLE "ExpenseSettings" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "deskLimitMinor" INTEGER NOT NULL DEFAULT 200000,
    "budgetAlerts" BOOLEAN NOT NULL DEFAULT true,
    "billReminders" BOOLEAN NOT NULL DEFAULT true,
    "warnRepeats" BOOLEAN NOT NULL DEFAULT true,
    "receiptRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "builtinKey" TEXT,
    "name" TEXT NOT NULL,
    "countsAs" "ExpenseCountsAs" NOT NULL DEFAULT 'RUNNING',
    "monthlyBudgetMinor" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseVendor" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "gstin" TEXT,
    "note" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseVendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "vendorId" TEXT,
    "locationId" TEXT,
    "title" TEXT,
    "amountMinor" INTEGER NOT NULL,
    "gstMinor" INTEGER,
    "billNumber" TEXT,
    "spentOn" DATE NOT NULL,
    "method" "ExpenseMethod" NOT NULL,
    "paidFrom" "ExpensePaidFrom" NOT NULL DEFAULT 'GYM_BANK',
    "receiptId" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'APPROVED',
    "addedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "declineReason" TEXT,
    "billDueId" TEXT,
    "imported" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseBill" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "vendorId" TEXT,
    "amountMinor" INTEGER,
    "frequency" "BillFrequency" NOT NULL,
    "dueDay" INTEGER NOT NULL,
    "startsOn" DATE NOT NULL,
    "method" "ExpenseMethod",
    "autoRecord" BOOLEAN NOT NULL DEFAULT false,
    "stoppedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseBillDue" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "amountMinor" INTEGER,
    "paidMinor" INTEGER NOT NULL DEFAULT 0,
    "status" "BillDueStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExpenseBillDue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSettings_gymId_key" ON "ExpenseSettings"("gymId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_gymId_id_key" ON "ExpenseCategory"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_gymId_builtinKey_key" ON "ExpenseCategory"("gymId", "builtinKey");

-- CreateIndex
CREATE INDEX "ExpenseVendor_gymId_name_idx" ON "ExpenseVendor"("gymId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseVendor_gymId_id_key" ON "ExpenseVendor"("gymId", "id");

-- CreateIndex
CREATE INDEX "Expense_gymId_spentOn_idx" ON "Expense"("gymId", "spentOn");

-- CreateIndex
CREATE INDEX "Expense_gymId_status_idx" ON "Expense"("gymId", "status");

-- CreateIndex
CREATE INDEX "Expense_gymId_billDueId_idx" ON "Expense"("gymId", "billDueId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_gymId_id_key" ON "Expense"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBill_gymId_id_key" ON "ExpenseBill"("gymId", "id");

-- CreateIndex
CREATE INDEX "ExpenseBillDue_gymId_status_dueOn_idx" ON "ExpenseBillDue"("gymId", "status", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBillDue_gymId_id_key" ON "ExpenseBillDue"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBillDue_billId_dueOn_key" ON "ExpenseBillDue"("billId", "dueOn");

-- AddForeignKey
ALTER TABLE "ExpenseSettings" ADD CONSTRAINT "ExpenseSettings_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseVendor" ADD CONSTRAINT "ExpenseVendor_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_categoryId_fkey" FOREIGN KEY ("gymId", "categoryId") REFERENCES "ExpenseCategory"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_vendorId_fkey" FOREIGN KEY ("gymId", "vendorId") REFERENCES "ExpenseVendor"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_locationId_fkey" FOREIGN KEY ("gymId", "locationId") REFERENCES "Location"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_receiptId_fkey" FOREIGN KEY ("gymId", "receiptId") REFERENCES "FileAsset"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_addedById_fkey" FOREIGN KEY ("gymId", "addedById") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_decidedById_fkey" FOREIGN KEY ("gymId", "decidedById") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_gymId_billDueId_fkey" FOREIGN KEY ("gymId", "billDueId") REFERENCES "ExpenseBillDue"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExpenseBill" ADD CONSTRAINT "ExpenseBill_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBill" ADD CONSTRAINT "ExpenseBill_gymId_categoryId_fkey" FOREIGN KEY ("gymId", "categoryId") REFERENCES "ExpenseCategory"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBill" ADD CONSTRAINT "ExpenseBill_gymId_vendorId_fkey" FOREIGN KEY ("gymId", "vendorId") REFERENCES "ExpenseVendor"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExpenseBillDue" ADD CONSTRAINT "ExpenseBillDue_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBillDue" ADD CONSTRAINT "ExpenseBillDue_gymId_billId_fkey" FOREIGN KEY ("gymId", "billId") REFERENCES "ExpenseBill"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════════════ Values ═══════════════════════════

ALTER TABLE "ExpenseSettings" ADD CONSTRAINT "ExpenseSettings_values" CHECK ("deskLimitMinor" BETWEEN 0 AND 10000000000);
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_values" CHECK (
  length(btrim(name)) BETWEEN 1 AND 60 AND ("monthlyBudgetMinor" IS NULL OR "monthlyBudgetMinor" BETWEEN 0 AND 10000000000));
ALTER TABLE "ExpenseVendor" ADD CONSTRAINT "ExpenseVendor_values" CHECK (length(btrim(name)) BETWEEN 1 AND 80);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_values" CHECK (
  "amountMinor" BETWEEN 1 AND 10000000000
  AND ("gstMinor" IS NULL OR "gstMinor" BETWEEN 0 AND "amountMinor")
  AND ((status = 'DECLINED') = ("declineReason" IS NOT NULL)));
ALTER TABLE "ExpenseBill" ADD CONSTRAINT "ExpenseBill_values" CHECK (
  length(btrim(name)) BETWEEN 1 AND 80 AND "dueDay" BETWEEN 1 AND 31
  AND ("amountMinor" IS NULL OR "amountMinor" BETWEEN 1 AND 10000000000)
  AND (NOT "autoRecord" OR "amountMinor" IS NOT NULL));
ALTER TABLE "ExpenseBillDue" ADD CONSTRAINT "ExpenseBillDue_values" CHECK (
  "paidMinor" >= 0 AND ("amountMinor" IS NULL OR "amountMinor" BETWEEN 1 AND 10000000000));

-- ═══════════════════════════ Row-level security ═══════════════════════════
-- Staff of the gym only (members and their app never see a gym's spending). Who among the staff
-- may see or change what (front desk: their own expenses) is checked by the app.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ExpenseSettings', 'ExpenseCategory', 'ExpenseVendor', 'Expense', 'ExpenseBill', 'ExpenseBillDue'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE
      USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
      WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;
