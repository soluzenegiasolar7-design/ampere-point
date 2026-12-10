-- CreateEnum
CREATE TYPE "HolidayType" AS ENUM ('FERIADO', 'FACULTATIVO');

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "type" "HolidayType" NOT NULL DEFAULT 'FERIADO',
    "unit" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "holidays_date_idx" ON "holidays"("date");

-- Feriados e pontos facultativos de 2026 informados pela Ampere
INSERT INTO "holidays" ("id", "date", "name", "type", "unit") VALUES
  -- Nacionais
  (gen_random_uuid()::text, '2026-01-01', 'Confraternização Universal', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-04-03', 'Paixão de Cristo', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-04-21', 'Tiradentes', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-05-01', 'Dia do Trabalho', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-09-07', 'Independência do Brasil', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-10-12', 'Nossa Senhora Aparecida', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-11-02', 'Finados', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-11-15', 'Proclamação da República', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-11-20', 'Consciência Negra', 'FERIADO', NULL),
  (gen_random_uuid()::text, '2026-12-25', 'Natal', 'FERIADO', NULL),
  -- Estadual RN (unidade Natal)
  (gen_random_uuid()::text, '2026-10-03', 'Santos Mártires de Cunhaú e Uruaçu', 'FERIADO', 'Natal'),
  -- Municipais de Natal
  (gen_random_uuid()::text, '2026-01-06', 'Santos Reis', 'FERIADO', 'Natal'),
  (gen_random_uuid()::text, '2026-06-04', 'Corpus Christi', 'FERIADO', 'Natal'),
  (gen_random_uuid()::text, '2026-11-21', 'Nossa Senhora da Apresentação', 'FERIADO', 'Natal'),
  -- Estadual PE (unidade Caruaru)
  (gen_random_uuid()::text, '2026-03-06', 'Data Magna de Pernambuco', 'FERIADO', 'Caruaru'),
  -- Municipais de Caruaru
  (gen_random_uuid()::text, '2026-05-18', 'Emancipação Política de Caruaru', 'FERIADO', 'Caruaru'),
  (gen_random_uuid()::text, '2026-06-29', 'São Pedro', 'FERIADO', 'Caruaru'),
  (gen_random_uuid()::text, '2026-09-15', 'Nossa Senhora das Dores (padroeira)', 'FERIADO', 'Caruaru'),
  -- Pontos facultativos
  (gen_random_uuid()::text, '2026-01-02', 'Ponto facultativo', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-02-16', 'Carnaval', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-02-17', 'Carnaval', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-02-18', 'Cinzas (até 14h)', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-04-20', 'Ponto facultativo', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-06-04', 'Corpus Christi', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-06-05', 'Ponto facultativo', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-10-28', 'Dia do Servidor Público', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-12-24', 'Véspera de Natal (após 13h)', 'FACULTATIVO', NULL),
  (gen_random_uuid()::text, '2026-12-31', 'Véspera de Ano Novo (após 13h)', 'FACULTATIVO', NULL);
