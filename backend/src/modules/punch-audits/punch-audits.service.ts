import { AuditFindingStatus, AuditStatus } from '@prisma/client'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import {
  analyzePeriod, buildSheet, calendarDayKey, dayKeyToDate, daysBetween, findingKey, MAX_PERIOD_DAYS,
} from './punch-audits.analysis'

const USER_SELECT = { id: true, name: true, unit: true, contractHours: true } as const

async function getOpenAudit(id: string) {
  const audit = await prisma.punchAudit.findUnique({ where: { id } })
  if (!audit) throw new AppError('Auditoria não encontrada', 404)
  if (audit.status !== 'OPEN') throw new AppError('Auditoria já concluída — não pode mais ser alterada', 400)
  return audit
}

export async function listAudits(filters: { status?: string; userId?: string }) {
  const audits = await prisma.punchAudit.findMany({
    where: {
      ...(filters.status ? { status: filters.status as AuditStatus } : {}),
      ...(filters.userId ? { userId: filters.userId } : {}),
    },
    include: {
      user: { select: USER_SELECT },
      findings: { select: { status: true, severity: true } },
    },
    orderBy: { createdAt: 'desc' },
  })
  return audits.map(({ findings, ...a }) => ({
    ...a,
    counts: {
      total: findings.length,
      pending: findings.filter(f => f.status === 'PENDING').length,
      irregular: findings.filter(f => f.status === 'IRREGULAR').length,
      justified: findings.filter(f => f.status === 'JUSTIFIED').length,
      critical: findings.filter(f => f.severity === 'CRITICAL').length,
    },
  }))
}

export async function getAudit(id: string) {
  const audit = await prisma.punchAudit.findUnique({
    where: { id },
    include: {
      user: { select: USER_SELECT },
      findings: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] },
    },
  })
  if (!audit) throw new AppError('Auditoria não encontrada', 404)

  const [workDays, people, sheet] = await Promise.all([
    prisma.workDay.findMany({
      where: { userId: audit.userId, date: { gte: audit.periodStart, lte: audit.periodEnd } },
      select: { totalMinutes: true },
    }),
    prisma.user.findMany({
      where: {
        id: {
          in: [audit.openedBy, audit.closedBy, ...audit.findings.map(f => f.reviewedBy)]
            .filter((x): x is string => !!x),
        },
      },
      select: { id: true, name: true },
    }),
    // recalculada a cada abertura: reflete o estado atual dos pontos
    buildSheet(audit.userId, calendarDayKey(audit.periodStart), calendarDayKey(audit.periodEnd)),
  ])

  return {
    ...audit,
    stats: {
      daysWithPunch: workDays.filter(w => w.totalMinutes > 0).length,
      workedMinutes: workDays.reduce((s, w) => s + w.totalMinutes, 0),
    },
    names: Object.fromEntries(people.map(p => [p.id, p.name])),
    sheet,
  }
}

export async function openAudit(data: { userId: string; periodStart: string; periodEnd: string; openedBy: string }) {
  const { userId, periodStart, periodEnd, openedBy } = data
  if (periodEnd < periodStart) throw new AppError('A data final precisa ser igual ou depois da inicial', 400)
  if (daysBetween(periodStart, periodEnd) + 1 > MAX_PERIOD_DAYS) {
    throw new AppError(`Período máximo de ${MAX_PERIOD_DAYS} dias por auditoria`, 400)
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw new AppError('Funcionário não encontrado', 404)

  const findings = await analyzePeriod(userId, periodStart, periodEnd)

  const audit = await prisma.punchAudit.create({
    data: {
      userId,
      openedBy,
      periodStart: dayKeyToDate(periodStart),
      periodEnd: dayKeyToDate(periodEnd),
      findings: {
        create: findings.map(f => ({
          date: dayKeyToDate(f.dateKey),
          type: f.type,
          severity: f.severity,
          description: f.description,
          refId: f.refId,
        })),
      },
    },
  })
  return getAudit(audit.id)
}

// Refaz a análise (ex.: depois de corrigir pontos). Achados já classificados pelo gestor
// são mantidos; pendentes que deixaram de existir somem e os novos entram como pendentes.
export async function reanalyzeAudit(id: string) {
  const audit = await getOpenAudit(id)
  const fresh = await analyzePeriod(audit.userId, calendarDayKey(audit.periodStart), calendarDayKey(audit.periodEnd))
  const existing = await prisma.punchAuditFinding.findMany({ where: { auditId: id } })

  const existingByKey = new Map(existing.map(f => [findingKey({ dateKey: calendarDayKey(f.date), type: f.type, refId: f.refId }), f]))
  const freshKeys = new Set(fresh.map(findingKey))

  await prisma.$transaction([
    prisma.punchAuditFinding.deleteMany({
      where: {
        id: {
          in: existing
            .filter(f => f.status === 'PENDING' && !freshKeys.has(findingKey({ dateKey: calendarDayKey(f.date), type: f.type, refId: f.refId })))
            .map(f => f.id),
        },
      },
    }),
    ...fresh.map(f => {
      const old = existingByKey.get(findingKey(f))
      if (!old) {
        return prisma.punchAuditFinding.create({
          data: { auditId: id, date: dayKeyToDate(f.dateKey), type: f.type, severity: f.severity, description: f.description, refId: f.refId },
        })
      }
      return prisma.punchAuditFinding.update({
        where: { id: old.id },
        data: old.status === 'PENDING' ? { description: f.description, severity: f.severity } : {},
      })
    }),
    prisma.punchAudit.update({ where: { id }, data: { analyzedAt: new Date() } }),
  ])
  return getAudit(id)
}

export async function reviewFinding(auditId: string, findingId: string, reviewedBy: string, status: AuditFindingStatus, note?: string) {
  await getOpenAudit(auditId)
  const finding = await prisma.punchAuditFinding.findFirst({ where: { id: findingId, auditId } })
  if (!finding) throw new AppError('Item da auditoria não encontrado', 404)
  const cleanNote = note?.trim() || null
  // itens só informativos podem ser aceitos sem texto; atenção/crítico precisam da justificativa
  if (status === 'JUSTIFIED' && !cleanNote && finding.severity !== 'INFO') throw new AppError('Explique a justificativa na observação', 400)

  return prisma.punchAuditFinding.update({
    where: { id: findingId },
    data: status === 'PENDING'
      ? { status, note: null, reviewedBy: null, reviewedAt: null }
      : { status, note: cleanNote, reviewedBy, reviewedAt: new Date() },
  })
}

export async function closeAudit(id: string, closedBy: string, conclusion: string) {
  await getOpenAudit(id)
  const pending = await prisma.punchAuditFinding.count({ where: { auditId: id, status: 'PENDING' } })
  if (pending > 0) throw new AppError(`Ainda há ${pending} item(ns) sem classificação — marque cada um como Justificado ou Irregular`, 400)
  await prisma.punchAudit.update({
    where: { id },
    data: { status: 'CLOSED', conclusion: conclusion.trim(), closedBy, closedAt: new Date() },
  })
  return getAudit(id)
}

export async function deleteAudit(id: string) {
  await getOpenAudit(id)
  await prisma.punchAudit.delete({ where: { id } })
  return { ok: true }
}
