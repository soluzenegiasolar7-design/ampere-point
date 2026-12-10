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

// Feriados/facultativos que valem para um funcionário (sem unidade = só os de todas as unidades),
// indexados por 'YYYY-MM-DD'. Se a mesma data tiver feriado e facultativo, vale o feriado.
export async function holidaysForUser(unit: string | null, start: Date, end: Date) {
  const rows = await prisma.holiday.findMany({
    where: { date: { gte: start, lte: end }, OR: [{ unit: null }, ...(unit ? [{ unit }] : [])] },
    orderBy: { date: 'asc' },
  })
  const map = new Map<string, HolidayInfo>()
  for (const h of rows) {
    const key = h.date.toISOString().slice(0, 10)
    const cur = map.get(key)
    if (!cur || (cur.type === 'FACULTATIVO' && h.type === 'FERIADO')) map.set(key, { name: h.name, type: h.type })
  }
  return map
}
