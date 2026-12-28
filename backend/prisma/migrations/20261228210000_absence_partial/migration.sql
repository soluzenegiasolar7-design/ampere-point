-- Ausência parcial: meio expediente (MANHA/TARDE) ou por horário (HORARIO, com início e fim). Null = dia inteiro
ALTER TABLE "absences" ADD COLUMN "partial" TEXT;
ALTER TABLE "absences" ADD COLUMN "startTime" TEXT;
ALTER TABLE "absences" ADD COLUMN "endTime" TEXT;
