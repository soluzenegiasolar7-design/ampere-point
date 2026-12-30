import { partialLabel } from '../absences/absence-days'
import { prisma } from '../../config/database'

// Registro de atividades. Gravar nunca pode derrubar a operação principal:
// toda falha aqui é só logada no console.

export type ActivityCategory = 'SOLICITACOES' | 'PONTO' | 'BANCO' | 'HOLERITE' | 'FERIADO' | 'AUDITORIA' | 'CADASTRO' | 'FERIAS'

const TZ = 'America/Recife'
const PUNCH_LABEL: Record<string, string> = {
  ENTRADA: 'Entrada', SAIDA_ALMOCO: 'Saída p/ almoço', RETORNO_ALMOCO: 'Retorno do almoço', SAIDA: 'Saída',
}
const ABSENCE_LABEL: Record<string, string> = { FALTA: 'falta', ATESTADO: 'atestado', ABONADA: 'falta abonada' }
const FINDING_LABEL: Record<string, string> = {
  DIA_SEM_PONTO: 'dia sem ponto', BATIDAS_INCOMPLETAS: 'batidas incompletas', ORDEM_INVALIDA: 'batidas fora de ordem',
  SEM_SELFIE: 'ponto sem selfie', SEM_GPS: 'ponto sem GPS', GPS_IMPRECISO: 'GPS impreciso', PONTO_MANUAL: 'ponto manual',
  AJUSTE_APROVADO: 'ajuste aprovado', ALMOCO_CURTO: 'almoço curto', ALMOCO_LONGO: 'almoço longo',
  INTERJORNADA: 'descanso menor que 11h', HORA_EXTRA_EXCESSIVA: 'hora extra acima de 2h',
  TRABALHO_FERIADO: 'trabalho em feriado', FACULTATIVO_SEM_PONTO: 'ponto facultativo sem ponto',
}
const ROLE_LABEL: Record<string, string> = { ADMIN: 'administrador', MANAGER: 'gestor', EMPLOYEE: 'funcionário', ACCOUNTANT: 'contabilidade' }
const FIELD_LABEL: Record<string, string> = {
  name: 'nome', role: 'perfil', unit: 'unidade', phone: 'telefone', cpf: 'CPF', pis: 'PIS',
  hireDate: 'data de admissão', jobTitle: 'cargo', birthDate: 'data de nascimento', contractHours: 'jornada contratada', workSchedule: 'escala', whatsappApiKey: 'chave do WhatsApp',
  registration: 'matrícula', gender: 'sexo', isPcd: 'PcD', isApprentice: 'jovem aprendiz', inProbation: 'experiência',
  rg: 'RG', cnh: 'CNH', voterId: 'título de eleitor', address: 'endereço', salary: 'salário', bankInfo: 'dados bancários', hourBankStart: 'início do banco de horas',
}

// "somente data" (meia-noite UTC)
const day = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
// instante real
const time = (d: Date) => d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dayOfInstant = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: TZ })
const quote = (label: string, text?: string | null) => (text && text.trim() ? ` — ${label}: "${text.trim()}"` : '')
const hours = (min: number) => `${min >= 0 ? '+' : '−'}${Math.floor(Math.abs(min) / 60)}h${String(Math.abs(min) % 60).padStart(2, '0')}`

export async function logActivity(a: {
  actorId: string | null
  targetUserId?: string | null
  category: ActivityCategory
  action: string
  entityId?: string | null
  summary: string
}) {
  try {
    await prisma.activityLog.create({
      data: {
        actorId: a.actorId,
        targetUserId: a.targetUserId ?? null,
        category: a.category,
        action: a.action,
        entityId: a.entityId ?? null,
        summary: a.summary,
      },
    })
  } catch (e) {
    console.error('[activity] falha ao registrar atividade:', a.action, e)
  }
}

// roda o registro sem deixar exceção vazar (usado depois de a operação já ter dado certo)
async function safe(fn: () => Promise<void>) {
  try { await fn() } catch (e) { console.error('[activity] falha ao montar atividade:', e) }
}

// ───────────── Solicitações ─────────────

export const activity = {
  adjustmentRequested: (actorId: string, id: string) => safe(async () => {
    const a = await prisma.timeAdjustment.findUnique({ where: { id } })
    if (!a) return
    await logActivity({
      actorId, targetUserId: a.userId, category: 'SOLICITACOES', action: 'AJUSTE_SOLICITADO', entityId: id,
      summary: `Solicitou ajuste: ${PUNCH_LABEL[a.punchType]} às ${time(a.requestedTime)} em ${day(a.date)}${quote('motivo', a.reason)}`,
    })
  }),

  adjustmentReviewed: (actorId: string, id: string) => safe(async () => {
    const a = await prisma.timeAdjustment.findUnique({ where: { id } })
    if (!a) return
    const ok = a.status === 'APPROVED'
    await logActivity({
      actorId, targetUserId: a.userId, category: 'SOLICITACOES', action: ok ? 'AJUSTE_APROVADO' : 'AJUSTE_RECUSADO', entityId: id,
      summary: `${ok ? 'Aprovou' : 'Recusou'} ajuste: ${PUNCH_LABEL[a.punchType]} às ${time(a.requestedTime)} em ${day(a.date)}${quote('obs.', a.reviewNote)}`,
    })
  }),

  absenceCreated: (actorId: string, id: string) => safe(async () => {
    const b = await prisma.absence.findUnique({ where: { id }, select: { userId: true, date: true, endDate: true, type: true, reason: true, status: true, partial: true, startTime: true, endTime: true } })
    if (!b) return
    const own = actorId === b.userId
    await logActivity({
      actorId, targetUserId: b.userId, category: 'SOLICITACOES', action: own ? (b.type === 'FALTA' ? 'FALTA_ENVIADA' : 'ATESTADO_ENVIADO') : 'AUSENCIA_LANCADA', entityId: id,
      summary: own
        ? `Enviou ${ABSENCE_LABEL[b.type]} de ${day(b.date)}${b.endDate ? ' a ' + day(b.endDate) : ''}${partialLabel(b) ? ` (${partialLabel(b)})` : ''}${quote('motivo', b.reason)}${b.status === 'APPROVED' ? ' — abonado automaticamente' : ''}`
        : `Lançou ${ABSENCE_LABEL[b.type]} ${b.endDate ? `de ${day(b.date)} a ${day(b.endDate)}` : `em ${day(b.date)}`}${partialLabel(b) ? ` (${partialLabel(b)})` : ''}${quote('motivo', b.reason)}`,
    })
  }),

  absenceReviewed: (actorId: string, id: string) => safe(async () => {
    const b = await prisma.absence.findUnique({ where: { id }, select: { userId: true, date: true, type: true, status: true, reviewNote: true } })
    if (!b) return
    const ok = b.status === 'APPROVED'
    await logActivity({
      actorId, targetUserId: b.userId, category: 'SOLICITACOES', action: ok ? 'AUSENCIA_APROVADA' : 'AUSENCIA_RECUSADA', entityId: id,
      summary: `${ok ? 'Aprovou' : 'Recusou'} ${ABSENCE_LABEL[b.type]} de ${day(b.date)}${quote('obs.', b.reviewNote)}`,
    })
  }),

  vacationCreated: (actorId: string, id: string) => safe(async () => {
    const v = await prisma.vacation.findUnique({ where: { id } })
    if (!v) return
    const own = actorId === v.userId
    await logActivity({
      actorId, targetUserId: v.userId, category: 'SOLICITACOES', action: own ? 'FERIAS_SOLICITADAS' : 'FERIAS_LANCADAS', entityId: id,
      summary: `${own ? 'Solicitou' : 'Lançou'} férias de ${day(v.startDate)} a ${day(v.endDate)}${quote('obs.', v.notes)}`,
    })
  }),

  vacationReviewed: (actorId: string, id: string) => safe(async () => {
    const v = await prisma.vacation.findUnique({ where: { id } })
    if (!v) return
    const ok = v.status === 'APPROVED'
    await logActivity({
      actorId, targetUserId: v.userId, category: 'SOLICITACOES', action: ok ? 'FERIAS_APROVADAS' : 'FERIAS_RECUSADAS', entityId: id,
      summary: `${ok ? 'Aprovou' : 'Recusou'} férias de ${day(v.startDate)} a ${day(v.endDate)}`,
    })
  }),

  dayOffCreated: (actorId: string, id: string) => safe(async () => {
    const d = await prisma.dayOff.findUnique({ where: { id } })
    if (!d) return
    const launched = d.status === 'APPROVED'
    await logActivity({
      actorId, targetUserId: d.userId, category: 'SOLICITACOES', action: launched ? 'FOLGA_LANCADA' : 'FOLGA_SOLICITADA', entityId: id,
      summary: launched
        ? `Lançou folga em ${day(d.date)} (já aprovada, debitada do banco de horas)${quote('motivo', d.reason)}`
        : `Solicitou folga em ${day(d.date)}${quote('motivo', d.reason)}`,
    })
  }),

  dayOffReviewed: (actorId: string, id: string) => safe(async () => {
    const d = await prisma.dayOff.findUnique({ where: { id } })
    if (!d) return
    const ok = d.status === 'APPROVED'
    await logActivity({
      actorId, targetUserId: d.userId, category: 'SOLICITACOES', action: ok ? 'FOLGA_APROVADA' : 'FOLGA_RECUSADA', entityId: id,
      summary: `${ok ? 'Aprovou' : 'Recusou'} folga em ${day(d.date)}`,
    })
  }),

  // ───────────── Ponto ─────────────

  punchCorrected: (actorId: string, before: { id: string; userId: string; type: string; timestamp: Date }, newTs: Date) =>
    logActivity({
      actorId, targetUserId: before.userId, category: 'PONTO', action: 'PONTO_CORRIGIDO', entityId: before.id,
      summary: `Corrigiu ${PUNCH_LABEL[before.type]} de ${dayOfInstant(before.timestamp)}: ${time(before.timestamp)} → ${
        dayOfInstant(newTs) === dayOfInstant(before.timestamp) ? '' : `${dayOfInstant(newTs)} `}${time(newTs)}`,
    }),

  punchDeleted: (actorId: string, before: { id: string; userId: string; type: string; timestamp: Date }) =>
    logActivity({
      actorId, targetUserId: before.userId, category: 'PONTO', action: 'PONTO_EXCLUIDO', entityId: before.id,
      summary: `Excluiu ${PUNCH_LABEL[before.type]} de ${dayOfInstant(before.timestamp)} às ${time(before.timestamp)}`,
    }),

  hoursRecalculated: (actorId: string, days: number, count: number) =>
    logActivity({
      actorId, category: 'PONTO', action: 'HORAS_RECALCULADAS',
      summary: `Recalculou as horas dos últimos ${days} dias (${count} dia(s) de trabalho)`,
    }),

  // ───────────── Banco de horas ─────────────

  hourBankCreated: (actorId: string, e: { id: string; userId: string; minutes: number; date: Date; reason: string | null }) =>
    logActivity({
      actorId, targetUserId: e.userId, category: 'BANCO', action: 'BANCO_LANCAMENTO', entityId: e.id,
      summary: `Lançou ${hours(e.minutes)} no banco de horas em ${day(e.date)}${quote('motivo', e.reason)}`,
    }),

  hourBankDeleted: (actorId: string, e: { id: string; userId: string; minutes: number; date: Date; reason: string | null }) =>
    logActivity({
      actorId, targetUserId: e.userId, category: 'BANCO', action: 'BANCO_LANCAMENTO_EXCLUIDO', entityId: e.id,
      summary: `Excluiu o lançamento de ${hours(e.minutes)} do banco de horas (${day(e.date)})${quote('motivo', e.reason)}`,
    }),

  // ───────────── Holerite, feriado ─────────────

  payslipUploaded: (actorId: string, p: { id: string; userId: string; month: number; year: number }) =>
    logActivity({
      actorId, targetUserId: p.userId, category: 'HOLERITE', action: 'HOLERITE_ENVIADO', entityId: p.id,
      summary: `Enviou holerite de ${String(p.month).padStart(2, '0')}/${p.year}`,
    }),

  holiday: (actorId: string, created: boolean, h: { id: string; date: Date; name: string; type: string; unit: string | null }) =>
    logActivity({
      actorId, category: 'FERIADO', action: created ? 'FERIADO_CADASTRADO' : 'FERIADO_EXCLUIDO', entityId: h.id,
      summary: `${created ? 'Cadastrou' : 'Excluiu'} ${h.type === 'FERIADO' ? 'feriado' : h.type === 'DIA_UTIL' ? 'dia útil combinado' : 'ponto facultativo'} ${day(h.date)} — ${h.name} (${h.unit ? `só ${h.unit}` : 'todas as unidades'})`,
    }),

  // ───────────── Auditoria ─────────────

  audit: (actorId: string, action: 'AUDITORIA_ABERTA' | 'AUDITORIA_REANALISADA' | 'AUDITORIA_CONCLUIDA' | 'AUDITORIA_EXCLUIDA',
    a: { id: string; userId: string; periodStart: Date; periodEnd: Date }, extra = '') =>
    logActivity({
      actorId, targetUserId: a.userId, category: 'AUDITORIA', action, entityId: a.id,
      summary: `${{ AUDITORIA_ABERTA: 'Abriu', AUDITORIA_REANALISADA: 'Reanalisou', AUDITORIA_CONCLUIDA: 'Concluiu', AUDITORIA_EXCLUIDA: 'Excluiu' }[action]} auditoria de ponto de ${day(a.periodStart)} a ${day(a.periodEnd)}${extra}`,
    }),

  auditFinding: (actorId: string, auditUserId: string, auditId: string, f: { type: string; date: Date; status: string; note: string | null }) =>
    logActivity({
      actorId, targetUserId: auditUserId, category: 'AUDITORIA', action: 'AUDITORIA_ITEM_CLASSIFICADO', entityId: auditId,
      summary: f.status === 'PENDING'
        ? `Desfez a classificação na auditoria: ${FINDING_LABEL[f.type] ?? f.type} de ${day(f.date)}`
        : `Marcou como ${f.status === 'JUSTIFIED' ? 'Justificado' : 'Irregular'} na auditoria: ${FINDING_LABEL[f.type] ?? f.type} de ${day(f.date)}${quote('obs.', f.note)}`,
    }),

  // ───────────── Cadastro ─────────────

  userCreated: (actorId: string, u: { id: string; role: string; unit?: string | null }) =>
    logActivity({
      actorId, targetUserId: u.id, category: 'CADASTRO', action: 'FUNCIONARIO_CADASTRADO', entityId: u.id,
      summary: `Cadastrou ${ROLE_LABEL[u.role] ?? 'funcionário'}${u.unit ? ` (${u.unit})` : ''}`,
    }),

  userUpdated: (actorId: string, userId: string, changes: Record<string, unknown>, before: Record<string, unknown> & { isActive: boolean }) => safe(async () => {
    if ('isActive' in changes && changes.isActive !== undefined && changes.isActive !== before.isActive) {
      await logActivity({
        actorId, targetUserId: userId, category: 'CADASTRO', action: changes.isActive ? 'FUNCIONARIO_REATIVADO' : 'FUNCIONARIO_DESATIVADO', entityId: userId,
        summary: changes.isActive ? 'Reativou o funcionário' : 'Desativou o funcionário',
      })
    }
    if (changes.password) {
      await logActivity({ actorId, targetUserId: userId, category: 'CADASTRO', action: 'SENHA_ALTERADA', entityId: userId, summary: 'Alterou a senha de acesso' })
    }
    // só o que mudou de fato (a tela de edição reenvia todos os campos a cada salvar)
    const norm = (k: string, v: unknown) =>
      v instanceof Date ? v.toISOString().slice(0, 10) : k === 'hireDate' && typeof v === 'string' ? v.slice(0, 10) : String(v ?? '')
    const fields = Object.keys(changes)
      .filter(k => k in FIELD_LABEL && changes[k] !== undefined && (!(k in before) || norm(k, changes[k]) !== norm(k, before[k])))
      .map(k => FIELD_LABEL[k])
    if (fields.length) {
      await logActivity({
        actorId, targetUserId: userId, category: 'CADASTRO', action: 'FUNCIONARIO_EDITADO', entityId: userId,
        summary: `Editou o cadastro: ${fields.join(', ')}`,
      })
    }
  }),
}

// ───────────── Consulta ─────────────

export async function listActivities(f: {
  userId?: string; category?: string; from?: string; to?: string; cursor?: string; limit?: number
  scopeIds?: string[] // gestor: só atividades sobre pessoas da unidade (ou feitas por elas, sem alvo)
}) {
  const limit = Math.min(200, Math.max(1, f.limit ?? 50))
  const where: any = {
    ...(f.userId ? { OR: [{ actorId: f.userId }, { targetUserId: f.userId }] } : {}),
    ...(f.category ? { category: f.category } : {}),
  }
  if (f.scopeIds) {
    where.AND = [{ OR: [{ targetUserId: { in: f.scopeIds } }, { targetUserId: null, actorId: { in: f.scopeIds } }] }]
  }
  if (f.from || f.to) {
    where.createdAt = {
      ...(f.from ? { gte: new Date(`${f.from}T00:00:00-03:00`) } : {}),
      ...(f.to ? { lte: new Date(`${f.to}T23:59:59.999-03:00`) } : {}),
    }
  }
  const rows = await prisma.activityLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(f.cursor ? { cursor: { id: f.cursor }, skip: 1 } : {}),
  })
  const page = rows.slice(0, limit)
  const ids = [...new Set(page.flatMap(r => [r.actorId, r.targetUserId]).filter((x): x is string => !!x))]
  const people = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []
  const names = Object.fromEntries(people.map(p => [p.id, p.name]))
  return {
    items: page.map(r => ({
      ...r,
      actorName: r.actorId ? names[r.actorId] ?? 'Usuário removido' : null,
      targetName: r.targetUserId ? names[r.targetUserId] ?? 'Usuário removido' : null,
    })),
    nextCursor: rows.length > limit ? page[page.length - 1].id : null,
  }
}
