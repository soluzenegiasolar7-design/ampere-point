import { prisma } from '../../config/database'
import { holidaysForUser, isScheduledDay } from '../holidays/holidays.service'

// Datas "só dia" (Absence.date/endDate, WorkDay.date) ficam gravadas à meia-noite UTC.
export const dayKey = (d: Date) => d.toISOString().slice(0, 10)
export const keyToDate = (k: string) => new Date(`${k}T00:00:00.000Z`)
export const nextKey = (k: string) => { const d = keyToDate(k); d.setUTCDate(d.getUTCDate() + 1); return dayKey(d) }

/** Todos os dias de calendário entre start e end (inclusive). */
export function calendarKeys(start: Date, end: Date | null | undefined) {
  const out: string[] = []
  const last = dayKey(end ?? start)
  for (let k = dayKey(start); k <= last; k = nextKey(k)) out.push(k)
  return out
}

/**
 * Dias da escala do colaborador dentro do período (5x2, 6x1 ou com sábado), menos feriados (os facultativos contam),
 * mais os dias úteis combinados (ex.: sábado trabalhado).
 * É a mesma regra que a Auditoria usa para "dia útil sem ponto".
 */
export async function scheduledKeys(userId: string, start: Date, end: Date | null | undefined) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { unit: true, workSchedule: true } })
  const holidays = await holidaysForUser(user?.unit ?? null, start, end ?? start)
  return calendarKeys(start, end).filter(k => isScheduledDay(k, holidays, user?.workSchedule))
}

/** Dias justificados (atestado ou falta abonada aprovados) de um colaborador entre from e to. */
export async function justifiedKeys(userId: string, from: Date, to: Date) {
  const rows = await prisma.absence.findMany({
    where: {
      userId, status: 'APPROVED', type: { in: ['ATESTADO', 'ABONADA'] }, date: { lte: to },
      OR: [{ endDate: { gte: from } }, { endDate: null, date: { gte: from } }],
    },
    select: { date: true, endDate: true },
  })
  const set = new Set<string>()
  for (const r of rows) for (const k of calendarKeys(r.date, r.endDate)) set.add(k)
  return set
}
