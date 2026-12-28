import { teamWhere } from '../auth/team-scope'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { justifiedKeys, partialAbsences, partialMinutes, dayKey } from '../absences/absence-days'
import { holidaysForUser, dueMinutes, contractHoursOn } from '../holidays/holidays.service'

const EXPIRATION_WINDOW_MONTHS = 6

// dia de hoje no horário de Brasília, no mesmo formato de dayKey (AAAA-MM-DD)
const todayKeyBrt = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)

function buildDefaultFrom(hireDate: Date | null, createdAt: Date, hourBankStart?: Date | null) {
  return hourBankStart ?? hireDate ?? createdAt
}

function buildDateRange(dateFrom: string | undefined, dateTo: string | undefined, defaultFrom: Date) {
  const from = dateFrom ? new Date(dateFrom) : defaultFrom
  const to = dateTo ? new Date(dateTo) : new Date()
  return { from, to }
}

function monthsAgo(n: number) {
  const d = new Date()
  d.setMonth(d.getMonth() - n)
  return d
}

async function calcAccrual(userId: string, from: Date, to: Date) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, contractHours: true, previousContractHours: true, contractHoursFrom: true, workSchedule: true, unit: true, hireDate: true },
  })
  if (!user) return null

  const workDays = await prisma.workDay.findMany({
    where: { userId, date: { gte: from, lte: to }, status: { not: 'PENDENTE' } },
    orderBy: { date: 'asc' },
  })

  // dias cobertos por atestado ou falta abonada aprovados não geram horas devedoras
  const justified = await justifiedKeys(userId, from, to)
  // meia falta ou ausência por horário: só o período ausente deixa de ser cobrado
  const partials = await partialAbsences(userId, from, to)
  // fim de semana e feriado fora da escala: não cobram jornada, tudo o que for trabalhado é extra
  const holidays = await holidaysForUser(user.unit, from, to)
  let totalWorkedMinutes = 0
  let totalExpectedMinutes = 0
  let workedDays = 0
  let justifiedMinutes = 0

  const today = todayKeyBrt()
  for (const wd of workDays) {
    totalWorkedMinutes += wd.totalMinutes
    const fullDue = dueMinutes(dayKey(wd.date), holidays, user.workSchedule, contractHoursOn(dayKey(wd.date), user))
    // o dia de hoje ainda em andamento só cobra o que já foi trabalhado: a jornada inteira entra quando bater a saída
    const due = dayKey(wd.date) === today && wd.status === 'EM_SERVICO' ? Math.min(fullDue, wd.totalMinutes) : fullDue
    if (due === 0) {
      // fora da escala: nada a cobrar
    } else if (justified.has(dayKey(wd.date))) {
      // o que faltou para a jornada fica abonado; o que passar dela continua como extra
      const expected = Math.min(due, wd.totalMinutes)
      totalExpectedMinutes += expected
      justifiedMinutes += due - expected
    } else if (partials.has(dayKey(wd.date))) {
      const missing = Math.max(0, due - wd.totalMinutes)
      const excused = Math.min(missing, partialMinutes(partials.get(dayKey(wd.date))!, fullDue))
      totalExpectedMinutes += due - excused
      justifiedMinutes += excused
    } else {
      totalExpectedMinutes += due
    }
    if (wd.totalMinutes > 0) workedDays++
  }

  return {
    user,
    workedDays,
    totalWorkedMinutes,
    totalExpectedMinutes,
    justifiedMinutes,
    accrualMinutes: totalWorkedMinutes - totalExpectedMinutes,
  }
}

async function sumLedger(userId: string, from: Date, to: Date) {
  const result = await prisma.hourBankEntry.aggregate({
    where: { userId, date: { gte: from, lte: to } },
    _sum: { minutes: true },
  })
  return result._sum.minutes ?? 0
}

async function getExpiringBalance(userId: string, from: Date, to: Date) {
  const cutoff = monthsAgo(EXPIRATION_WINDOW_MONTHS)
  if (cutoff <= from) return 0

  const [oldAccrual, oldLedger, currentAccrual, currentLedger] = await Promise.all([
    calcAccrual(userId, from, cutoff),
    sumLedger(userId, from, cutoff),
    calcAccrual(userId, from, to),
    sumLedger(userId, from, to),
  ])

  const oldBalance = (oldAccrual?.accrualMinutes ?? 0) + oldLedger
  const currentBalance = (currentAccrual?.accrualMinutes ?? 0) + currentLedger

  if (oldBalance <= 0 || currentBalance <= 0) return 0
  return Math.min(oldBalance, currentBalance)
}

async function buildHourBankResult(userId: string, dateFrom?: string, dateTo?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, unit: true, contractHours: true, hireDate: true, hourBankStart: true, createdAt: true },
  })
  if (!user) return null

  const { from, to } = buildDateRange(dateFrom, dateTo, buildDefaultFrom(user.hireDate, user.createdAt, user.hourBankStart))

  const [accrual, ledgerMinutes, expiringMinutes] = await Promise.all([
    calcAccrual(userId, from, to),
    sumLedger(userId, from, to),
    getExpiringBalance(userId, from, to),
  ])
  if (!accrual) return null

  const balanceMinutes = accrual.accrualMinutes + ledgerMinutes
  const balanceHours = balanceMinutes / 60

  return {
    userId: user.id,
    name: user.name,
    unit: user.unit,
    contractHours: user.contractHours,
    hireDate: user.hireDate,
    workedDays: accrual.workedDays,
    totalWorkedMinutes: accrual.totalWorkedMinutes,
    totalWorkedHours: +(accrual.totalWorkedMinutes / 60).toFixed(2),
    totalExpectedMinutes: accrual.totalExpectedMinutes,
    totalExpectedHours: +(accrual.totalExpectedMinutes / 60).toFixed(2),
    accrualMinutes: accrual.accrualMinutes,
    justifiedMinutes: accrual.justifiedMinutes,
    justifiedHours: +(accrual.justifiedMinutes / 60).toFixed(2),
    ledgerMinutes,
    balanceMinutes,
    balanceHours: +balanceHours.toFixed(2),
    balanceLabel: balanceHours >= 0
      ? `+${balanceHours.toFixed(1)}h`
      : `${balanceHours.toFixed(1)}h`,
    expiringMinutes,
    expiringHours: +(expiringMinutes / 60).toFixed(2),
    windowMonths: EXPIRATION_WINDOW_MONTHS,
    period: { from, to },
  }
}

export async function getMyHourBank(userId: string, dateFrom?: string, dateTo?: string) {
  return buildHourBankResult(userId, dateFrom, dateTo)
}

export async function getUserHourBank(userId: string, dateFrom?: string, dateTo?: string) {
  return buildHourBankResult(userId, dateFrom, dateTo)
}

export async function getTeamHourBank(dateFrom?: string, dateTo?: string, unit?: string) {
  const users = await prisma.user.findMany({
    where: { isActive: true, role: 'EMPLOYEE', ...(unit ? { unit } : {}), ...(await teamWhere()) },
    select: { id: true },
  })
  const results = await Promise.all(users.map(u => buildHourBankResult(u.id, dateFrom, dateTo)))
  return results.filter(Boolean)
}

export async function syncDayOffDebit(dayOffId: string, userId: string, date: Date, approved: boolean, actorId: string) {
  await prisma.hourBankEntry.deleteMany({ where: { reference: dayOffId, type: 'DAYOFF_DEBIT' } })
  if (!approved) return

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { contractHours: true, previousContractHours: true, contractHoursFrom: true, workSchedule: true, unit: true } })
  if (!user) return

  // folga em dia que a escala já não cobra (sábado no 5x2, domingo, feriado) não tira horas do banco
  const holidays = await holidaysForUser(user.unit, date, date)
  const due = dueMinutes(dayKey(date), holidays, user.workSchedule, contractHoursOn(dayKey(date), user))
  if (due <= 0) return

  await prisma.hourBankEntry.create({
    data: {
      userId,
      type: 'DAYOFF_DEBIT',
      minutes: -Math.round(due),
      date,
      reference: dayOffId,
      reason: 'Folga aprovada',
      createdBy: actorId,
    },
  })
}

export async function createManualAdjustment(data: {
  userId: string; minutes: number; date: Date; reason: string; createdBy: string
}) {
  if (data.minutes === 0) throw new AppError('Informe uma quantidade de minutos diferente de zero', 400)
  return prisma.hourBankEntry.create({
    data: {
      userId: data.userId,
      type: data.minutes > 0 ? 'MANUAL_CREDIT' : 'MANUAL_DEBIT',
      minutes: data.minutes,
      date: data.date,
      reason: data.reason,
      createdBy: data.createdBy,
    },
    select: { id: true, userId: true, type: true, minutes: true, date: true, reason: true, createdBy: true, createdAt: true },
  })
}

export async function listEntries(userId: string, dateFrom?: string, dateTo?: string) {
  return prisma.hourBankEntry.findMany({
    where: {
      userId,
      ...(dateFrom || dateTo ? {
        date: {
          ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
          ...(dateTo ? { lte: new Date(dateTo) } : {}),
        },
      } : {}),
    },
    orderBy: { date: 'desc' },
    select: { id: true, type: true, minutes: true, date: true, reason: true, createdBy: true, createdAt: true },
  })
}

export async function deleteManualEntry(id: string) {
  const entry = await prisma.hourBankEntry.findUnique({ where: { id } })
  if (!entry) throw new AppError('Lançamento não encontrado', 404)
  if (entry.type === 'DAYOFF_DEBIT') {
    throw new AppError('Débito de folga só pode ser revertido rejeitando a folga correspondente', 400)
  }
  await prisma.hourBankEntry.delete({ where: { id } })
}
