-- Dia útil combinado (ex.: sábado trabalhado): cobra a jornada normal no banco de horas e na auditoria.
ALTER TYPE "HolidayType" ADD VALUE IF NOT EXISTS 'DIA_UTIL';
