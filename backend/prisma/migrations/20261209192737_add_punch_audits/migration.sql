-- CreateEnum
CREATE TYPE "AuditStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AuditSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AuditFindingStatus" AS ENUM ('PENDING', 'JUSTIFIED', 'IRREGULAR');

-- CreateTable
CREATE TABLE "punch_audits" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "status" "AuditStatus" NOT NULL DEFAULT 'OPEN',
    "openedBy" TEXT NOT NULL,
    "conclusion" TEXT,
    "closedBy" TEXT,
    "closedAt" TIMESTAMP(3),
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "punch_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "punch_audit_findings" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "severity" "AuditSeverity" NOT NULL,
    "description" TEXT NOT NULL,
    "refId" TEXT,
    "status" "AuditFindingStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "punch_audit_findings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "punch_audits_userId_idx" ON "punch_audits"("userId");

-- CreateIndex
CREATE INDEX "punch_audit_findings_auditId_idx" ON "punch_audit_findings"("auditId");

-- AddForeignKey
ALTER TABLE "punch_audits" ADD CONSTRAINT "punch_audits_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "punch_audit_findings" ADD CONSTRAINT "punch_audit_findings_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "punch_audits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
