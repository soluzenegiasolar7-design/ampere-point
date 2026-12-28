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

export interface PartialAbsence { partial: string | null; startTime: string | null; endTime: string | null }

const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

/** Minutos da jornada do dia (due) que a ausência parcial cobre. */
export function partialMinutes(a: PartialAbsence, due: number) {
  if (a.partial === 'HORARIO' && a.startTime && a.endTime) return Math.min(due, Math.max(0, toMinutes(a.endTime) - toMinutes(a.startTime)))
  return Math.round(due / 2)
}

/** Texto da ausência parcial; null quando é o dia inteiro. */
export function partialLabel(a: PartialAbsence) {
  if (a.partial === 'MANHA') return 'meio expediente, manhã'
  if (a.partial === 'TARDE') return 'meio expediente, tarde'
  if (a.partial === 'HORARIO') return `das ${a.startTime} às ${a.endTime}`
  return null
}

/**
 * Ausências parciais aprovadas por dia. Vale para qualquer tipo, inclusive FALTA:
 * falta não desconta do banco de horas, então o período ausente não vira hora devedora.
 */
export async function partialAbsences(userId: string, from: Date, to: Date) {
  const rows = await prisma.absence.findMany({
    where: { userId, status: 'APPROVED', partial: { not: null }, date: { gte: keyToDate(dayKey(from)), lte: to } },
    select: { date: true, partial: true, startTime: true, endTime: true },
  })
  return new Map<string, PartialAbsence>(rows.map(r => [dayKey(r.date), r]))
}

/** Dias inteiros justificados (atestado ou falta abonada aprovados) de um colaborador entre from e to. */
export async function justifiedKeys(userId: string, from: Date, to: Date) {
  const rows = await prisma.absence.findMany({
    where: {
      userId, status: 'APPROVED', partial: null, type: { in: ['ATESTADO', 'ABONADA'] }, date: { lte: to },
      OR: [{ endDate: { gte: from } }, { endDate: null, date: { gte: from } }],
    },
    select: { date: true, endDate: true },
  })
  const set = new Set<string>()
  for (const r of rows) for (const k of calendarKeys(r.date, r.endDate)) set.add(k)
  return set
}
