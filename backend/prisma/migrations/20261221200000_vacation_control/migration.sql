-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'ACCOUNTANT';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "jobTitle" TEXT;

-- CreateTable
CREATE TABLE "vacation_periods" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "acqStart" DATE NOT NULL,
    "acqEnd" DATE NOT NULL,
    "absences" INTEGER NOT NULL DEFAULT 0,
    "alreadyTaken" INTEGER NOT NULL DEFAULT 0,
    "abono" INTEGER NOT NULL DEFAULT 0,
    "abonoRequestedAt" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vacation_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vacation_installments" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "start" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "accountingNotifiedAt" DATE,
    "employeeNotifiedAt" DATE,
    "paidAt" DATE,
    "vacationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vacation_installments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vacation_periods_userId_acqStart_key" ON "vacation_periods"("userId", "acqStart");

-- CreateIndex
CREATE UNIQUE INDEX "vacation_installments_vacationId_key" ON "vacation_installments"("vacationId");

-- CreateIndex
CREATE INDEX "vacation_installments_periodId_idx" ON "vacation_installments"("periodId");

-- AddForeignKey
ALTER TABLE "vacation_periods" ADD CONSTRAINT "vacation_periods_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacation_installments" ADD CONSTRAINT "vacation_installments_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "vacation_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacation_installments" ADD CONSTRAINT "vacation_installments_vacationId_fkey" FOREIGN KEY ("vacationId") REFERENCES "vacations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

