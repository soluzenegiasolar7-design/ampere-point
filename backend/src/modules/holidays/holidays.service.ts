import { HolidayType } from '@prisma/client'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'

export interface HolidayInfo { name: string; type: HolidayType }

export async function listHolidays(year?: number) {
  return prisma.holiday.findMany({
    where: year ? { date: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lte: new Date(`${year}-12-31T00:00:00.000Z`) } } : {},
    orderBy: [{ date: 'asc' }, { type: 'asc' }],
  })
}

export async function createHoliday(data: { date: string; name: string; type: HolidayType; unit: string | null; createdBy: string }) {
  const date = new Date(`${data.date}T00:00:00.000Z`)
  if (isNaN(date.getTime())) throw new AppError('Data inválida', 400)
  const dup = await prisma.holiday.findFirst({ where: { date, unit: data.unit, type: data.type } })
  if (dup) throw new AppError(`Já existe "${dup.name}" cadastrado nessa data para ${data.unit ?? 'todas as unidades'}`, 400)
  return prisma.holiday.create({ data: { date, name: data.name.trim(), type: data.type, unit: data.unit, createdBy: data.createdBy } })
}

export async function deleteHoliday(id: string) {
  const h = await prisma.holiday.findUnique({ where: { id } })
  if (!h) throw new AppError('Feriado não encontrado', 404)
  await prisma.holiday.delete({ where: { id } })
  return { ok: true }
}

// Feriados/facultativos/dias úteis combinados que valem para um funcionário (sem unidade = só os de
// todas as unidades), indexados por 'YYYY-MM-DD'. Na mesma data: dia útil combinado > feriado > facultativo.
const PRIORITY: Record<HolidayType, number> = { DIA_UTIL: 3, FERIADO: 2, FACULTATIVO: 1 }

const weekdayOf = (key: string) => new Date(`${key}T12:00:00Z`).getUTCDay() // 0 = domingo

// Escalas de trabalho. A jornada diária é a contractHours do colaborador.
export const WORK_SCHEDULES = {
  '5x2': 'Segunda a sexta (5x2)',
  '6x1': 'Segunda a sábado (6x1)',
  '5x2_sab': 'Segunda a sexta + sábado meio período',
  estagio: 'Estágio (segunda a sexta, até 6h por dia)',
} as const
export type WorkSchedule = keyof typeof WORK_SCHEDULES

/** Minutos que a escala cobra num dia da semana (0 = domingo), sem olhar feriados. */
export function scheduleMinutes(weekday: number, schedule: string = '5x2', contractHours = 8) {
  const full = Math.round(contractHours * 60)
  if (weekday >= 1 && weekday <= 5) return full
  if (weekday === 6) return schedule === '6x1' ? full : schedule === '5x2_sab' ? Math.round(full / 2) : 0
  return 0
}

/**
 * Minutos de jornada cobrados no dia: o que a escala do colaborador pede, zero em feriado
 * (facultativo conta) e a jornada cheia em qualquer dia útil combinado.
 */
export function dueMinutes(key: string, holidays: Map<string, HolidayInfo>, schedule: string = '5x2', contractHours = 8) {
  const h = holidays.get(key)
  if (h?.type === 'DIA_UTIL') return Math.round(contractHours * 60)
  if (h?.type === 'FERIADO') return 0
  return scheduleMinutes(weekdayOf(key), schedule, contractHours)
}

/** Dia da escala (cobra jornada). */
export function isScheduledDay(key: string, holidays: Map<string, HolidayInfo>, schedule: string = '5x2') {
  return dueMinutes(key, holidays, schedule) > 0
}

export const HOLIDAY_LABEL: Record<HolidayType, string> = {
  FERIADO: 'Feriado', FACULTATIVO: 'Ponto facultativo', DIA_UTIL: 'Dia útil combinado',
}
// jornada (em horas) válida num dia: antes de contractHoursFrom vale a jornada anterior
export function contractHoursOn(
  key: string,
  u: { contractHours: number; previousContractHours?: number | null; contractHoursFrom?: Date | null },
) {
  if (u.contractHoursFrom && u.previousContractHours != null && key < u.contractHoursFrom.toISOString().slice(0, 10)) return u.previousContractHours
  return u.contractHours
}

export async function holidaysForUser(unit: string | null, start: Date, end: Date) {
  const rows = await prisma.holiday.findMany({
    where: { date: { gte: start, lte: end }, OR: [{ unit: null }, ...(unit ? [{ unit }] : [])] },
    orderBy: { date: 'asc' },
  })
  const map = new Map<string, HolidayInfo>()
  for (const h of rows) {
    const key = h.date.toISOString().slice(0, 10)
    const cur = map.get(key)
    if (!cur || PRIORITY[h.type] > PRIORITY[cur.type]) map.set(key, { name: h.name, type: h.type })
  }
  return map
}
