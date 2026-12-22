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

/**
 * Dia da escala (cobra jornada): segunda a sexta que não seja feriado (facultativo conta),
 * ou qualquer dia cadastrado como dia útil combinado.
 */
export function isScheduledDay(key: string, holidays: Map<string, HolidayInfo>) {
  const h = holidays.get(key)
  if (h?.type === 'DIA_UTIL') return true
  const w = weekdayOf(key)
  return w >= 1 && w <= 5 && h?.type !== 'FERIADO'
}

export const HOLIDAY_LABEL: Record<HolidayType, string> = {
  FERIADO: 'Feriado', FACULTATIVO: 'Ponto facultativo', DIA_UTIL: 'Dia útil combinado',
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
