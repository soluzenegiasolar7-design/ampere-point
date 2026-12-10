import { PunchType } from '@prisma/client'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { createLog } from '../gps-logs/gps-logs.service'
import { randomUUID } from 'crypto'
import { assertRestCompleted } from './rest-rule'

export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&accept-language=pt-BR`,
      { headers: { 'User-Agent': 'AmperePoint/1.0' }, signal: AbortSignal.timeout(5000) }
    )
    if (!res.ok) return null
    const json = await res.json() as { display_name?: string }
    return json.display_name ?? null
  } catch {
    return null
  }
}

const SEQUENCE: PunchType[] = ['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']

// bytes das fotos nunca vão nas listagens — são servidos por /photo/:id
const OMIT_PHOTOS = { photoData: true, odometerPhotoData: true } as const

// dia (BRT, UTC-3, sem horário de verão) contendo a data informada
// ex: 22:12 local = 01:12 UTC do dia seguinte — tem que ser tratado como o mesmo dia
export function brtDateRange(date: Date) {
  const d = date.toLocaleDateString('en-CA', { timeZone: 'America/Recife' }) // 'YYYY-MM-DD'
  return {
    start:   new Date(`${d}T00:00:00-03:00`),
    end:     new Date(`${d}T23:59:59.999-03:00`),
    dateKey: new Date(`${d}T00:00:00.000Z`), // chave canônica para WorkDay.date
  }
}

export function brtTodayRange() {
  return brtDateRange(new Date())
}

// para campos "apenas data" (ex: TimeAdjustment.date, Absence.date), gravados como
// meia-noite UTC do dia de calendário — NÃO é um instante real, então não pode passar
// por brtDateRange (que converteria meia-noite UTC para o dia anterior no horário local)
export function brtRangeForCalendarDate(date: Date) {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  const d = `${y}-${m}-${day}`
  return {
    start:   new Date(`${d}T00:00:00-03:00`),
    end:     new Date(`${d}T23:59:59.999-03:00`),
    dateKey: new Date(`${d}T00:00:00.000Z`),
  }
}

function todayRange() {
  const { start, end } = brtTodayRange()
  return { start, end }
}

export async function punch(userId: string, data: {
  type: PunchType; latitude: number; longitude: number
  accuracy?: number; photoUrl?: string; photoData?: Buffer; ipAddress?: string; deviceInfo?: string
}) {
  const { start, end } = todayRange()

  const todayEntries = await prisma.timeEntry.findMany({
    where: { userId, timestamp: { gte: start, lte: end } },
    orderBy: { timestamp: 'asc' },
  })

  const nextExpected = SEQUENCE[todayEntries.length]
  if (!nextExpected) throw new AppError('Todos os pontos do dia já foram registrados', 400)
  if (data.type !== nextExpected) {
    throw new AppError(`Próximo ponto esperado: ${nextExpected.replace('_', ' ')}`, 400)
  }
  if (data.type === 'ENTRADA') await assertRestCompleted(userId)

  // ponto + selfie gravados na mesma operação: ou salva tudo, ou nada
  const { photoData, ...rest } = data
  const id = randomUUID()
  const entry = await prisma.timeEntry.create({
    data: {
      id, userId, ...rest,
      ...(photoData && {
        photoData: photoData as unknown as Uint8Array<ArrayBuffer>,
        photoUrl:  `/api/time-entries/photo/${id}`,
      }),
    },
    omit: OMIT_PHOTOS,
  })

  // Geocodificação reversa em background — não bloqueia a resposta
  reverseGeocode(data.latitude, data.longitude).then(address => {
    if (address) prisma.timeEntry.update({ where: { id: entry.id }, data: { address } }).catch(() => {})
  }).catch(() => {})

  // Efeitos colaterais: uma falha aqui não pode derrubar um ponto já gravado
  try {
    // posição do ponto entra no gpsLog para o cálculo de KM do dia
    await createLog(userId, { latitude: data.latitude, longitude: data.longitude, accuracy: data.accuracy })
  } catch (e) { console.error(`[punch] falha ao gravar gpsLog (user ${userId}):`, e) }

  try {
    const { dateKey } = brtTodayRange()
    await prisma.workDay.upsert({
      where: { userId_date: { userId, date: dateKey } },
      update: { status: data.type === 'SAIDA' ? 'FORA' : 'EM_SERVICO' },
      create: { userId, date: dateKey, status: 'EM_SERVICO' },
    })
  } catch (e) { console.error(`[punch] falha ao atualizar status do WorkDay (user ${userId}):`, e) }

  try {
    await recalcTotalMinutes(userId)
  } catch (e) { console.error(`[punch] falha ao recalcular horas (user ${userId}):`, e) }

  return entry
}

export async function listTodayEntries(userId: string) {
  const { start, end } = todayRange()
  return prisma.timeEntry.findMany({
    where: { userId, timestamp: { gte: start, lte: end } },
    orderBy: { timestamp: 'asc' },
    omit: OMIT_PHOTOS,
  })
}

export async function listEntriesByDate(userId: string, date: string) {
  const d = new Date(date); d.setHours(0, 0, 0, 0)
  const end = new Date(date); end.setHours(23, 59, 59, 999)
  return prisma.timeEntry.findMany({
    where: { userId, timestamp: { gte: d, lte: end } },
    orderBy: { timestamp: 'asc' },
    omit: OMIT_PHOTOS,
    include: { user: { select: { name: true, unit: true } } },
  })
}

export async function listEntriesByRange(userId: string, dateFrom: string, dateTo: string) {
  const start = new Date(dateFrom); start.setHours(0, 0, 0, 0)
  const end   = new Date(dateTo);   end.setHours(23, 59, 59, 999)
  return prisma.timeEntry.findMany({
    where: { userId, timestamp: { gte: start, lte: end } },
    orderBy: { timestamp: 'asc' },
    omit: OMIT_PHOTOS,
    include: { user: { select: { name: true, unit: true } } },
  })
}

export async function listAllTodayEntries() {
  const { start, end } = todayRange()
  return prisma.timeEntry.findMany({
    where: { timestamp: { gte: start, lte: end } },
    orderBy: { timestamp: 'desc' },
    omit: OMIT_PHOTOS,
    include: { user: { select: { id: true, name: true, unit: true } } },
  })
}

export async function listAllEntriesByDate(date: string) {
  const d = new Date(date); d.setHours(0, 0, 0, 0)
  const end = new Date(date); end.setHours(23, 59, 59, 999)
  return prisma.timeEntry.findMany({
    where: { timestamp: { gte: d, lte: end } },
    orderBy: { timestamp: 'desc' },
    omit: OMIT_PHOTOS,
    include: { user: { select: { id: true, name: true, unit: true } } },
  })
}

export async function recalcTotalMinutes(userId: string, forDate: Date = new Date()) {
  const { start, end, dateKey } = brtDateRange(forDate)

  const entries = await prisma.timeEntry.findMany({
    where: { userId, timestamp: { gte: start, lte: end } },
    orderBy: { timestamp: 'asc' },
  })

  const byType: Record<string, number> = {}
  for (const e of entries) byType[e.type] = e.timestamp.getTime()

  let totalMinutes = 0
  if (byType['SAIDA'] && byType['ENTRADA']) {
    totalMinutes = Math.round((byType['SAIDA'] - byType['ENTRADA']) / 60000)
    if (byType['SAIDA_ALMOCO'] && byType['RETORNO_ALMOCO']) {
      totalMinutes -= Math.round((byType['RETORNO_ALMOCO'] - byType['SAIDA_ALMOCO']) / 60000)
    }
  } else if (byType['SAIDA_ALMOCO'] && byType['ENTRADA']) {
    totalMinutes = Math.round((byType['SAIDA_ALMOCO'] - byType['ENTRADA']) / 60000)
  }

  await prisma.workDay.upsert({
    where: { userId_date: { userId, date: dateKey } },
    update: { totalMinutes: Math.max(0, totalMinutes) },
    create: { userId, date: dateKey, totalMinutes: Math.max(0, totalMinutes) },
  })
}

export async function nextPunchType(userId: string): Promise<PunchType | null> {
  const { start, end } = todayRange()
  const count = await prisma.timeEntry.count({
    where: { userId, timestamp: { gte: start, lte: end } },
  })
  return SEQUENCE[count] ?? null
}

export async function deleteEntry(id: string) {
  const entry = await prisma.timeEntry.findUnique({ where: { id }, select: { id: true, userId: true, timestamp: true } })
  if (!entry) throw new AppError('Ponto não encontrado', 404)
  await prisma.timeEntry.delete({ where: { id } })
  await recalcTotalMinutes(entry.userId, entry.timestamp)
  return { ok: true }
}

export async function updateEntryTimestamp(id: string, newTimestamp: string) {
  const entry = await prisma.timeEntry.findUnique({ where: { id }, select: { id: true, userId: true, timestamp: true } })
  if (!entry) throw new AppError('Ponto não encontrado', 404)
  const ts = new Date(newTimestamp)
  if (isNaN(ts.getTime())) throw new AppError('Data/hora inválida', 400)
  const updated = await prisma.timeEntry.update({
    where: { id },
    data: { timestamp: ts },
    select: { id: true, type: true, timestamp: true, userId: true },
  })
  await recalcTotalMinutes(entry.userId, entry.timestamp)
  const oldDay = entry.timestamp.toLocaleDateString('en-CA', { timeZone: 'America/Recife' })
  const newDay = ts.toLocaleDateString('en-CA', { timeZone: 'America/Recife' })
  if (newDay !== oldDay) await recalcTotalMinutes(entry.userId, ts)
  return updated
}

// reprocessa as horas de todos os dias com ponto no período (corrige o histórico)
export async function recalcRange(days = 90) {
  const since = new Date(Date.now() - days * 86400000)
  const entries = await prisma.timeEntry.findMany({
    where: { timestamp: { gte: since } },
    select: { userId: true, timestamp: true },
  })
  const seen = new Map<string, { userId: string; ts: Date }>()
  for (const e of entries) {
    const key = `${e.userId}|${e.timestamp.toLocaleDateString('en-CA', { timeZone: 'America/Recife' })}`
    if (!seen.has(key)) seen.set(key, { userId: e.userId, ts: e.timestamp })
  }
  for (const { userId, ts } of seen.values()) await recalcTotalMinutes(userId, ts)
  return seen.size
}
