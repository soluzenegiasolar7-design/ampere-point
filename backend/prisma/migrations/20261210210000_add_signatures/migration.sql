-- CreateEnum
CREATE TYPE "SignedDocKind" AS ENUM ('HOLERITE', 'ESPELHO_PONTO');

-- CreateTable
CREATE TABLE "user_signatures" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "imageData" BYTEA NOT NULL,
    "sourcePhoto" BYTEA NOT NULL,
    "candidates" INTEGER NOT NULL,
    "chosenIndex" INTEGER NOT NULL,
    "autoChosen" BOOLEAN NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signed_documents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "SignedDocKind" NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "payslipId" TEXT,
    "signatureId" TEXT NOT NULL,
    "selfieData" BYTEA NOT NULL,
    "signedPdf" BYTEA NOT NULL,
    "documentHash" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signed_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_signatures_userId_isActive_idx" ON "user_signatures"("userId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "signed_documents_code_key" ON "signed_documents"("code");

-- CreateIndex
CREATE INDEX "signed_documents_year_month_idx" ON "signed_documents"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "signed_documents_userId_kind_month_year_key" ON "signed_documents"("userId", "kind", "month", "year");
