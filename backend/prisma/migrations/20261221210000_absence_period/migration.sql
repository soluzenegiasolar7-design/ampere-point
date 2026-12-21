-- Atestado/ausência por período: um documento cobre vários dias
ALTER TABLE "absences" ADD COLUMN "endDate" TIMESTAMP(3);
