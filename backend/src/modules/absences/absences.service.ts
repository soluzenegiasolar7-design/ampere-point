import { prisma } from '../../config/database'
import { AbsenceType, RequestStatus } from '@prisma/client'
import { AppError } from '../../shared/errors/AppError'
import { calendarKeys, dayKey, scheduledKeys } from './absence-days'

const MAX_PERIOD_DAYS = 180

export async function createAbsence(data: {
  userId: string; date: Date; endDate?: Date | null; type: AbsenceType
  reason?: string; attachmentData?: Buffer; attachmentName?: string
  approvedBy?: string
  autoApprove?: boolean   // atestado do colaborador: já entra abonado, sem revisor
  partial?: 'MANHA' | 'TARDE' | 'HORARIO'; startTime?: string; endTime?: string
}) {
  const endDate = data.endDate && dayKey(data.endDate) !== dayKey(data.date) ? data.endDate : null
  if (endDate && endDate < data.date) throw new AppError('A data final não pode ser antes da data inicial', 400)
  if (endDate && calendarKeys(data.date, endDate).length > MAX_PERIOD_DAYS) throw new AppError(`Período máximo de ${MAX_PERIOD_DAYS} dias`, 400)

  const partial = data.partial ?? null
  if (partial && endDate) throw new AppError('Ausência parcial vale para um dia só', 400)
  if (partial === 'HORARIO') {
    if (!data.startTime || !data.endTime) throw new AppError('Informe a hora de início e a hora final da ausência', 400)
    if (data.endTime <= data.startTime) throw new AppError('A hora final precisa ser depois da hora de início', 400)
  }
  const startTime = partial === 'HORARIO' ? data.startTime! : null
  const endTime = partial === 'HORARIO' ? data.endTime! : null

  // Não pode sobrepor outra ausência do mesmo colaborador (exceto a do mesmo dia inicial, que é substituída)
  const last = endDate ?? data.date
  const overlap = await prisma.absence.findFirst({
    where: {
      userId: data.userId, status: { not: 'REJECTED' }, date: { lte: last, not: data.date },
      OR: [{ endDate: { gte: data.date } }, { endDate: null, date: { gte: data.date } }],
    },
    select: { date: true, endDate: true },
  })
  if (overlap) {
    const fmt = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/')
    throw new AppError(`Já existe ausência lançada em ${fmt(overlap.date)}${overlap.endDate ? ' a ' + fmt(overlap.endDate) : ''} para este colaborador`, 409)
  }

  const attachmentData = data.attachmentData as unknown as Uint8Array<ArrayBuffer> | undefined
  const previous = await prisma.absence.findUnique({
    where: { userId_date: { userId: data.userId, date: data.date } }, select: { status: true },
  })
  // atestado recusado pelo gestor e reenviado não se aprova sozinho: volta para a análise dele
  const auto = data.autoApprove && previous?.status !== 'REJECTED'
  const review = auto
    ? { status: 'APPROVED' as const, reviewedBy: null, reviewedAt: new Date() }
    : data.approvedBy
    ? { status: 'APPROVED' as const, reviewedBy: data.approvedBy, reviewedAt: new Date() }
    : { status: 'PENDING' as const, reviewedBy: null, reviewedAt: null }
  const fields = {
    endDate, partial, startTime, endTime, type: data.type, reason: data.reason, ...review,
    ...(attachmentData && { attachmentData, attachmentName: data.attachmentName }),
  }
  // O envio do colaborador não pode desfazer o que o gestor já aprovou naquele dia
  if (!data.approvedBy && previous?.status === 'APPROVED') {
    throw new AppError('Já existe uma ausência aprovada neste dia. Fale com o gestor para alterar', 409)
  }
  const saved = await prisma.absence.upsert({
    where: { userId_date: { userId: data.userId, date: data.date } },
    create: { userId: data.userId, date: data.date, ...fields },
    update: fields,
    select: { id: true, userId: true, date: true, endDate: true, partial: true, startTime: true, endTime: true, type: true, reason: true, status: true, createdAt: true },
  })
  const scheduled = await scheduledKeys(data.userId, data.date, endDate)
  return { ...saved, calendarDays: calendarKeys(data.date, endDate).length, scheduledDays: scheduled.length, replaced: !!previous && previous.status !== 'REJECTED' }
}

// Nunca selecionar attachmentData nas listagens: o arquivo vai só pela rota de download.
const listSelect = {
  id: true, date: true, endDate: true, partial: true, startTime: true, endTime: true, type: true, reason: true, status: true,
  reviewedAt: true, reviewNote: true, attachmentName: true, createdAt: true,
} as const

export async function listMyAbsences(userId: string) {
  return prisma.absence.findMany({ where: { userId }, select: listSelect, orderBy: { date: 'desc' } })
}

export async function listAllAbsences(status?: string) {
  return prisma.absence.findMany({
    where: status ? { status: status as RequestStatus } : {},
    select: { ...listSelect, user: { select: { id: true, name: true, unit: true } } },
    orderBy: { date: 'desc' },
  })
}

export async function listUserAbsences(userId: string) {
  return prisma.absence.findMany({ where: { userId }, select: listSelect, orderBy: { date: 'desc' } })
}

export async function getAbsenceAttachment(id: string, requesterId: string, requesterRole: string) {
  const absence = await prisma.absence.findUnique({
    where: { id },
    select: { userId: true, attachmentData: true, attachmentName: true },
  })
  if (!absence) throw new AppError('Ausência não encontrada', 404)
  if (absence.userId !== requesterId && !['ADMIN', 'MANAGER'].includes(requesterRole)) {
    throw new AppError('Acesso negado', 403)
  }
  if (!absence.attachmentData) throw new AppError('Esta ausência não tem anexo', 404)
  return { data: Buffer.from(absence.attachmentData), name: absence.attachmentName ?? 'atestado' }
}

export async function reviewAbsence(id: string, reviewedBy: string, status: RequestStatus, reviewNote?: string) {
  const absence = await prisma.absence.findUnique({ where: { id } })
  if (!absence) throw new AppError('Ausência não encontrada', 404)
  return prisma.absence.update({
    where: { id },
    data: { status, reviewedBy, reviewedAt: new Date(), reviewNote },
    select: { id: true, status: true, reviewedAt: true, reviewNote: true },
  })
}
