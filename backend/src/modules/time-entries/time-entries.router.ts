import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { punch, listTodayEntries, listAllTodayEntries, listAllEntriesByDate, listEntriesByDate, listEntriesByRange, nextPunchType, recalcRange, deleteEntry, updateEntryTimestamp } from './time-entries.service'
import { requireAuth, requireAuthPhoto, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { activity } from '../activities/activities.service'
import { restStatus } from './rest-rule'
import multer from 'multer'
import { emitTracking } from '../../socket/io'
import { prisma } from '../../config/database'
import { fillAddresses } from './geocode'

// upload.single — mantém o comportamento original que funcionava para selfie
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

const router = Router()

// rotas de foto ficam ANTES do requireAuth — img tags não enviam Authorization header
router.get('/photo/:id', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((req as AuthRequest).userRole === 'MANAGER') await assertOwnerInScope(req, () => prisma.timeEntry.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const entry = await prisma.timeEntry.findUnique({
      where: { id: req.params.id as string },
      select: { photoData: true },
    })
    if (!entry?.photoData) { res.status(404).end(); return }
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(entry.photoData)
  } catch (e) { next(e) }
})

router.get('/odometer-photo/:id', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((req as AuthRequest).userRole === 'MANAGER') await assertOwnerInScope(req, () => prisma.timeEntry.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const entry = await prisma.timeEntry.findUnique({
      where: { id: req.params.id as string },
      select: { odometerPhotoData: true },
    })
    if (!entry?.odometerPhotoData) { res.status(404).end(); return }
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Cache-Control', 'public, max-age=86400')
    res.send(entry.odometerPhotoData)
  } catch (e) { next(e) }
})

router.use(requireAuth)

const punchSchema = z.object({
  type:       z.enum(['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']),
  latitude:   z.coerce.number(),
  longitude:  z.coerce.number(),
  accuracy:   z.coerce.number().optional(),
  deviceInfo: z.string().optional(),
})

// POST /api/time-entries — bate ponto com selfie
router.post('/', upload.single('photo'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = punchSchema.parse(req.body)
    const userId = (req as AuthRequest).userId

    const entry = await punch(userId, { ...data, ipAddress: req.ip, photoData: req.file?.buffer })
    if (!req.file?.buffer) console.warn(`[punch] ponto ${entry.id} (${data.type}) chegou SEM selfie — user ${userId}`)

    emitTracking(userId, 'gps:user_location', {
      userId,
      latitude:  data.latitude,
      longitude: data.longitude,
      accuracy:  data.accuracy,
      timestamp: new Date(),
    })
    emitTracking(userId, 'punch:new', { userId, type: data.type })

    res.status(201).json(entry)
  } catch (e) { next(e) }
})

// PATCH /api/time-entries/:id/odometer — registra km + foto do tacômetro (chamada separada na SAIDA)
router.patch('/:id/odometer', upload.single('odometerPhoto'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as AuthRequest).userId
    const { id } = req.params as { id: string }
    const odometerKm = req.body.odometerKm != null ? parseFloat(req.body.odometerKm) : undefined

    const entry = await prisma.timeEntry.findUnique({ where: { id }, select: { id: true, userId: true } })
    if (!entry || entry.userId !== userId) { res.status(404).json({ message: 'Ponto não encontrado' }); return }

    await prisma.timeEntry.update({
      where: { id },
      data: {
        ...(odometerKm != null && { odometerKm }),
        ...(req.file?.buffer && {
          odometerPhotoData: req.file.buffer as unknown as Uint8Array<ArrayBuffer>,
          odometerPhotoUrl:  `/api/time-entries/odometer-photo/${id}`,
        }),
      },
    })

    res.json({ ok: true })
  } catch (e) { next(e) }
})

router.get('/today', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listTodayEntries((req as AuthRequest).userId))
  } catch (e) { next(e) }
})

router.get('/next', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as AuthRequest).userId
    const [nextType, rest] = await Promise.all([nextPunchType(userId), restStatus(userId)])
    // rest só vai quando ainda está dentro das 11h de descanso
    res.json({ next: nextType, rest: rest?.blocked ? { lastExit: rest.lastExit, earliestReturn: rest.earliestReturn } : null })
  } catch (e) { next(e) }
})

router.get('/all/today', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await filterRowsByScope(req, await listAllTodayEntries()))
  } catch (e) { next(e) }
})

router.get('/all', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const date = String(Array.isArray(req.query.date) ? req.query.date[0] : (req.query.date || new Date().toISOString()))
    const entries = await filterRowsByScope(req, await listAllEntriesByDate(date))
    res.json(entries.map((e: any) => ({ ...e, photoData: undefined, odometerPhotoData: undefined })))
  } catch (e) { next(e) }
})

router.get('/user/:userId', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const uid      = req.params.userId as string
    await assertUserInScope(req, uid)
    const dateFrom = String(Array.isArray(req.query.dateFrom) ? req.query.dateFrom[0] : (req.query.dateFrom || ''))
    const dateTo   = String(Array.isArray(req.query.dateTo)   ? req.query.dateTo[0]   : (req.query.dateTo   || ''))
    const date     = String(Array.isArray(req.query.date)     ? req.query.date[0]     : (req.query.date     || ''))
    const entries = dateFrom && dateTo
      ? await listEntriesByRange(uid, dateFrom, dateTo)
      : await listEntriesByDate(uid, date || new Date().toISOString())
    res.json(entries.map((e: any) => ({ ...e, photoData: undefined, odometerPhotoData: undefined })))
  } catch (e) { next(e) }
})

// ── Correção direta (ADMIN/MANAGER) ──
// Preenche e grava o endereço das batidas do período (usado pelo PDF do Histórico)
router.post('/user/:userId/addresses', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.params.userId as string
    await assertUserInScope(req, userId)
    const { dateFrom, dateTo } = z.object({ dateFrom: z.string(), dateTo: z.string() }).parse(req.body)
    const entries = await prisma.timeEntry.findMany({
      where: { userId, timestamp: { gte: new Date(dateFrom + 'T00:00:00-03:00'), lte: new Date(dateTo + 'T23:59:59.999-03:00') } },
      select: { id: true, latitude: true, longitude: true, address: true },
    })
    res.json(await fillAddresses(entries))
  } catch (e) { next(e) }
})

router.delete('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const before = await prisma.timeEntry.findUnique({ where: { id: req.params.id as string }, select: { id: true, userId: true, type: true, timestamp: true } })
    await assertUserInScope(req, before?.userId)
    const result = await deleteEntry(req.params.id as string)
    if (before) await activity.punchDeleted((req as AuthRequest).userId, before)
    res.json(result)
  } catch (e) { next(e) }
})

router.patch('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { timestamp } = z.object({ timestamp: z.string() }).parse(req.body)
    const before = await prisma.timeEntry.findUnique({ where: { id: req.params.id as string }, select: { id: true, userId: true, type: true, timestamp: true } })
    await assertUserInScope(req, before?.userId)
    const updated = await updateEntryTimestamp(req.params.id as string, timestamp)
    if (before) await activity.punchCorrected((req as AuthRequest).userId, before, updated.timestamp)
    res.json(updated)
  } catch (e) { next(e) }
})

// POST /api/time-entries/recalc?days=90 — reprocessa as horas do histórico (admin)
router.post('/recalc', requireRole('ADMIN'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const days = Math.min(400, Math.max(1, Number(req.query.days) || 90))
    const count = await recalcRange(days)
    await activity.hoursRecalculated((req as AuthRequest).userId, days, count)
    res.json({ days, workDaysRecalculated: count })
  } catch (e) { next(e) }
})

export default router
