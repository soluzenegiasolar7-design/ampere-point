-- AlterTable
ALTER TABLE "signed_documents" ADD COLUMN     "accuracy" DOUBLE PRECISION,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;
