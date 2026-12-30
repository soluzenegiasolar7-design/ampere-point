import { prisma } from '../../config/database'
import { PunchType, RequestStatus } from '@prisma/client'
import { AppError } from '../../shared/errors/AppError'
import { brtDateRange, brtRangeForCalendarDate, recalcTotalMinutes } from '../time-entries/time-entries.service'
import { analyzePeriod, buildSheet, calendarDayKey, dayKeyToDate, instantDayKey } from '../punch-audits/punch-audits.analysis'

const PUNCHES: PunchType[] = ['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']
const hhmm = (d: Date) => d.toLocaleTimeString('pt-BR', { timeZone: 'America/Recife', hour: '2-digit', minute: '2-digit' })

// Calendário do colaborador: batidas de cada dia e o que falta resolver.
// Usa as mesmas regras da auditoria, só com o que o próprio colaborador consegue corrigir.
export async function myMonth(userId: string, month: string) {
  const [y, m] = month.split('-').map(Number)
  const startKey = `${month}-01`
  const endKey = calendarDayKey(new Date(Date.UTC(y, m, 0)))
  const from = dayKeyToDate(startKey)
  const to = dayKeyToDate(endKey)

  const [sheet, findings, adjustments, absences] = await Promise.all([
    buildSheet(userId, startKey, endKey),
    analyzePeriod(userId, startKey, endKey),
    prisma.timeAdjustment.findMany({
      where: { userId, status: 'PENDING', date: { gte: from, lte: to } },
      select: { date: true, punchType: true, requestedTime: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.absence.findMany({
      where: { userId, status: 'PENDING', date: { lte: to }, OR: [{ endDate: { gte: from } }, { endDate: null, date: { gte: from } }] },
      select: { date: true, endDate: true },
    }),
  ])

  const days = sheet.map(row => {
    const problem = findings.find(f => f.dateKey === row.date && (
      f.type === 'DIA_SEM_PONTO' || f.type === 'ORDEM_INVALIDA' || (f.type === 'BATIDAS_INCOMPLETAS' && f.severity !== 'INFO')
    ))
    const requested: Partial<Record<PunchType, string>> = {}
    for (const a of adjustments) if (calendarDayKey(a.date) === row.date) requested[a.punchType] = hhmm(a.requestedTime)
    const absenceSent = absences.some(a => calendarDayKey(a.date) <= row.date && row.date <= calendarDayKey(a.endDate ?? a.date))
    const missing = PUNCHES.filter(t => !row.punches[t])
    const covered = absenceSent || (Object.keys(requested).length > 0 && missing.every(t => requested[t]))
    // com o dia em andamento, batida que falta ainda não é pendência
    const isPending = !!problem && row.kind !== 'hoje'
    return {
      date: row.date,
      kind: row.kind,
      punches: row.punches,
      extraPunches: row.extraPunches,
      workedMinutes: row.workedMinutes,
      notes: row.notes,
      requested,
      absenceSent,
      missing: isPending ? missing : [],
      problem: isPending ? problem!.type : null,
      status: isPending ? (covered ? 'EM_ANALISE' : 'PENDENTE') : (Object.keys(requested).length || absenceSent ? 'EM_ANALISE' : 'OK'),
    }
  })
  return { month, days }
}

// Um pedido por batida alterada, todos gravados juntos ou nenhum
export async function createDayAdjustments(data: {
  userId: string; date: string; reason: string; punches: { punchType: PunchType; requestedTime: string }[]
}) {
  const { userId, date, reason, punches } = data
  if (date > instantDayKey(new Date())) throw new AppError('Não dá para ajustar um dia que ainda não chegou', 400)
  const items = punches.map(p => ({ ...p, at: new Date(`${date}T${p.requestedTime}:00-03:00`) }))
  if (items.some(i => isNaN(i.at.getTime()))) throw new AppError('Data ou horário inválido', 400)
  if (items.some(i => i.at.getTime() > Date.now())) throw new AppError('O horário pedido ainda não chegou', 400)
  if (new Set(items.map(i => i.punchType)).size !== items.length) throw new AppError('Batida repetida no pedido', 400)

  return prisma.$transaction(async tx => {
    const open = await tx.timeAdjustment.count({
      where: { userId, date: dayKeyToDate(date), status: 'PENDING', punchType: { in: items.map(i => i.punchType) } },
    })
    if (open > 0) throw new AppError('Já existe um pedido em análise para essa batida', 409)
    const created: { id: string }[] = []
    for (const i of items) {
      created.push(await tx.timeAdjustment.create({
        data: { userId, date: dayKeyToDate(date), punchType: i.punchType, requestedTime: i.at, reason },
        select: { id: true, punchType: true, status: true },
      }))
    }
    return created
  })
}

export async function createAdjustment(data: {
  userId: string; date: Date; punchType: PunchType; requestedTime: Date; reason: string
}) {
  return prisma.timeAdjustment.create({
    data,
    select: { id: true, userId: true, date: true, punchType: true, requestedTime: true, reason: true, status: true, createdAt: true },
  })
}

export async function listMyAdjustments(userId: string) {
  return prisma.timeAdjustment.findMany({
    where: { userId },
    select: { id: true, date: true, punchType: true, requestedTime: true, reason: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  })
}

export async function listAllAdjustments(status?: string) {
  return prisma.timeAdjustment.findMany({
    where: status ? { status: status as RequestStatus } : {},
    include: { user: { select: { id: true, name: true, unit: true } } },
    orderBy: { createdAt: 'desc' },
  })
}

export async function reviewAdjustment(id: string, reviewedBy: string, status: RequestStatus, reviewNote?: string) {
  const adj = await prisma.timeAdjustment.findUnique({ where: { id } })
  if (!adj) throw new AppError('Solicitação não encontrada', 404)

  if (status === 'APPROVED') {
    const { start, end } = brtRangeForCalendarDate(adj.date)
    const entry = await prisma.timeEntry.findFirst({
      where: { userId: adj.userId, type: adj.punchType, timestamp: { gte: start, lte: end } },
    })
    if (entry) {
      await prisma.timeEntry.update({ where: { id: entry.id }, data: { timestamp: adj.requestedTime } })
    } else {
      // funcionário esqueceu de bater esse ponto — cria um novo, sem GPS real
      // (foi aprovado manualmente pelo gestor, não veio de um dispositivo no local)
      await prisma.timeEntry.create({
        data: {
          userId: adj.userId,
          type: adj.punchType,
          timestamp: adj.requestedTime,
          address: 'Ponto criado manualmente via ajuste aprovado',
        },
      })
    }
    await recalcTotalMinutes(adj.userId, start)
    // Dia montado só por ajustes nasce PENDENTE, e o banco de horas ignora esse status.
    // Com entrada e saída o dia está completo e passa a valer no saldo na hora.
    const types = await prisma.timeEntry.findMany({
      where: { userId: adj.userId, type: { in: ['ENTRADA', 'SAIDA'] }, timestamp: { gte: start, lte: end } }, select: { type: true },
    })
    if (new Set(types.map(t => t.type)).size === 2) {
      await prisma.workDay.update({
        where: { userId_date: { userId: adj.userId, date: brtDateRange(start).dateKey } }, data: { status: 'FORA' },
      })
    }
  }

  return prisma.timeAdjustment.update({
    where: { id },
    data: { status, reviewedBy, reviewedAt: new Date(), reviewNote },
    select: { id: true, status: true, reviewedAt: true, reviewNote: true },
  })
}
