import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { activity } from '../activities/activities.service'
import { prisma } from '../../config/database'
import {
  getMyHourBank, getUserHourBank, getTeamHourBank,
  createManualAdjustment, listEntries, deleteManualEntry,
} from './hour-bank.service'

const router = Router()
router.use(requireAuth)

router.get('/my', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string }
    res.json(await getMyHourBank((req as AuthRequest).userId, dateFrom, dateTo))
  } catch (e) { next(e) }
})

router.get('/my/entries', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string }
    res.json(await listEntries((req as AuthRequest).userId, dateFrom, dateTo))
  } catch (e) { next(e) }
})

router.get('/user/:userId', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string }
    await assertUserInScope(req, req.params.userId as string)
    res.json(await getUserHourBank(req.params.userId as string, dateFrom, dateTo))
  } catch (e) { next(e) }
})

router.get('/team', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { dateFrom, dateTo, unit } = req.query as { dateFrom?: string; dateTo?: string; unit?: string }
    res.json(await getTeamHourBank(dateFrom, dateTo, (await scopeUnit(req)) ?? unit))
  } catch (e) { next(e) }
})

router.get('/entries', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId, dateFrom, dateTo } = req.query as { userId?: string; dateFrom?: string; dateTo?: string }
    if (!userId) return res.json([])
    await assertUserInScope(req, userId)
    res.json(await listEntries(userId, dateFrom, dateTo))
  } catch (e) { next(e) }
})

const adjustmentSchema = z.object({
  userId: z.string(),
  minutes: z.number().int(),
  date: z.string(),
  reason: z.string().min(5),
})

router.post('/adjustments', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = adjustmentSchema.parse(req.body)
    await assertUserInScope(req, data.userId)
    const created = await createManualAdjustment({
      userId: data.userId,
      minutes: data.minutes,
      date: new Date(data.date),
      reason: data.reason,
      createdBy: (req as AuthRequest).userId,
    })
    await activity.hourBankCreated((req as AuthRequest).userId, created)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.delete('/entries/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const before = await prisma.hourBankEntry.findUnique({ where: { id: req.params.id as string } })
    await assertUserInScope(req, before?.userId)
    await deleteManualEntry(req.params.id as string)
    if (before) await activity.hourBankDeleted((req as AuthRequest).userId, before)
    res.status(204).end()
  } catch (e) { next(e) }
})

export default router
