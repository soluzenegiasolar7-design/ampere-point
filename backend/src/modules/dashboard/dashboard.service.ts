import { teamWhere } from '../auth/team-scope'
import { prisma } from '../../config/database'
import { holidaysForUser, dueMinutes, contractHoursOn } from '../holidays/holidays.service'

// Datas de calendário (admissão, nascimento, desligamento, dia de trabalho) são
// gravadas como meia-noite UTC do dia; por isso todas as contas aqui usam UTC.
const BRT_OFFSET_MS = 3 * 60 * 60 * 1000

function todayBrt() {
  const d = new Date(Date.now() - BRT_OFFSET_MS)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate() }
}

function monthStart(y: number, m: number) {
  return new Date(Date.UTC(y, m, 1))
}

function monthKey(d: Date) {
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCFullYear()).slice(2)}`
}

type Person = {
  id: string; name: string; isActive: boolean
  hireDate: Date | null; birthDate: Date | null; terminationDate: Date | null; createdAt: Date
  contractHours: number; previousContractHours: number | null; contractHoursFrom: Date | null; workSchedule: string; unit: string | null
}

function startOf(p: Person) {
  return p.hireDate ?? p.createdAt
}

// Na empresa no instante t: já admitido e ainda não desligado.
// Inativo sem data de desligamento não entra em nenhuma conta histórica.
function employedAt(p: Person, t: Date) {
  if (startOf(p) > t) return false
  if (p.terminationDate) return p.terminationDate > t
  return p.isActive
}

export async function getOverview(unit?: string) {
  const people: Person[] = await prisma.user.findMany({
    where: { role: 'EMPLOYEE', ...(unit ? { unit } : {}), ...(await teamWhere()) },
    select: {
      id: true, name: true, isActive: true, hireDate: true, birthDate: true,
      terminationDate: true, createdAt: true, contractHours: true, previousContractHours: true, contractHoursFrom: true, workSchedule: true, unit: true,
    },
  })
  const { y, m, day } = todayBrt()
  const curMonth = monthStart(y, m)
  const nextMonth = monthStart(y, m + 1)

  // ---------- Quadro de pessoal ----------
  const active = people.filter(p => p.isActive)
  const newThisMonth = active.filter(p => p.hireDate && p.hireDate >= curMonth && p.hireDate < nextMonth).length
  const terminatedThisMonth = people.filter(p => p.terminationDate && p.terminationDate >= curMonth && p.terminationDate < nextMonth).length
  const headcount = {
    active: active.length,
    inactive: people.length - active.length,
    newThisMonth,
    terminatedThisMonth,
    newPct: active.length - newThisMonth > 0 ? +((newThisMonth / (active.length - newThisMonth)) * 100).toFixed(1) : 0,
  }

  // ---------- Turnover mensal (12 meses) ----------
  // Fórmula usual no Brasil: ((admissões + desligamentos) / 2) / quadro médio do mês.
  const turnover = []
  for (let i = 11; i >= 0; i--) {
    const start = monthStart(y, m - i)
    const end = monthStart(y, m - i + 1)
    const atStart = people.filter(p => employedAt(p, start)).length
    const atEnd = people.filter(p => employedAt(p, end)).length
    const hires = people.filter(p => { const s = startOf(p); return s >= start && s < end && p.hireDate }).length
    const terms = people.filter(p => p.terminationDate && p.terminationDate >= start && p.terminationDate < end).length
    const avg = (atStart + atEnd) / 2
    turnover.push({
      month: monthKey(start),
      hires,
      terminations: terms,
      headcount: atEnd,
      rate: avg > 0 ? +((((hires + terms) / 2) / avg) * 100).toFixed(1) : 0,
    })
  }

  // ---------- Horas extras (6 meses) ----------
  // Minutos acima da jornada contratual em dias fechados (mesma base do banco de horas):
  // em fim de semana/feriado fora da escala, tudo o que foi trabalhado é extra.
  const otFrom = monthStart(y, m - 5)
  const personOf = new Map(people.map(p => [p.id, p]))
  const unitOf = new Map(people.map(p => [p.id, p.unit]))
  const holidaysByUnit = new Map<string, Awaited<ReturnType<typeof holidaysForUser>>>()
  for (const u of new Set(people.map(p => p.unit))) holidaysByUnit.set(u ?? '', await holidaysForUser(u, otFrom, new Date()))
  const days = await prisma.workDay.findMany({
    where: { userId: { in: people.map(p => p.id) }, date: { gte: otFrom }, status: { not: 'PENDENTE' } },
    select: { userId: true, date: true, totalMinutes: true },
  })
  const otByMonth = new Map<string, number>()
  for (let i = 5; i >= 0; i--) otByMonth.set(monthKey(monthStart(y, m - i)), 0)
  for (const d of days) {
    const hol = holidaysByUnit.get(unitOf.get(d.userId) ?? '')!
    const pp = personOf.get(d.userId)
    const key = d.date.toISOString().slice(0, 10)
    const due = dueMinutes(key, hol, pp?.workSchedule, pp ? contractHoursOn(key, pp) : 8)
    const extra = d.totalMinutes - due
    if (extra > 0) {
      const k = monthKey(d.date)
      otByMonth.set(k, (otByMonth.get(k) ?? 0) + extra)
    }
  }
  const otSeries = [...otByMonth.entries()].map(([month, minutes]) => ({ month, hours: +(minutes / 60).toFixed(1) }))
  const otTotal = otSeries.reduce((s, x) => s + x.hours, 0)
  const last = otSeries[otSeries.length - 1]?.hours ?? 0
  const prev = otSeries[otSeries.length - 2]?.hours ?? 0
  const overtime = {
    series: otSeries,
    totalHours: +otTotal.toFixed(1),
    avgHours: +(otTotal / otSeries.length).toFixed(1),
    variationPct: prev > 0 ? +(((last - prev) / prev) * 100).toFixed(1) : null,
  }

  // ---------- Auditoria de ponto (risco trabalhista) ----------
  const ids = people.map(p => p.id)
  const [findingsTotal, findingsOpen, findingsIrregular, auditsOpen] = await Promise.all([
    prisma.punchAuditFinding.count({ where: { audit: { userId: { in: ids } } } }),
    prisma.punchAuditFinding.count({ where: { audit: { userId: { in: ids } }, status: 'PENDING' } }),
    prisma.punchAuditFinding.count({ where: { audit: { userId: { in: ids } }, status: 'IRREGULAR' } }),
    prisma.punchAudit.count({ where: { userId: { in: ids }, status: 'OPEN' } }),
  ])
  const compliance = { findingsTotal, findingsOpen, findingsIrregular, auditsOpen }

  // ---------- Aniversariantes do mês ----------
  const birthdays = active
    .filter(p => p.birthDate && p.birthDate.getUTCMonth() === m)
    .map(p => ({
      id: p.id,
      name: p.name,
      day: p.birthDate!.getUTCDate(),
      age: y - p.birthDate!.getUTCFullYear(),
      isToday: p.birthDate!.getUTCDate() === day,
    }))
    .sort((a, b) => a.day - b.day)

  // ---------- Pendências de cadastro ----------
  const missingBirthDate = active.filter(p => !p.birthDate).length

  return { headcount, turnover, overtime, compliance, birthdays, missingBirthDate, month: monthKey(curMonth) }
}
