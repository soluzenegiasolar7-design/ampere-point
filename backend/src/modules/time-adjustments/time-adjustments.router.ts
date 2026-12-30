import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { prisma } from '../../config/database'
import { activity } from '../activities/activities.service'
import { createAdjustment, createDayAdjustments, myMonth, listMyAdjustments, listAllAdjustments, reviewAdjustment } from './time-adjustments.service'
import { AppError } from '../../shared/errors/AppError'

const router = Router()
router.use(requireAuth)

const createSchema = z.object({
  date: z.string(),
  punchType: z.enum(['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']),
  requestedTime: z.string().regex(/^\d{2}:\d{2}$/, 'Horário deve estar no formato HH:MM'),
  reason: z.string().min(10),
})

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createSchema.parse(req.body)
    // requestedTime vem só como "HH:MM" (input type="time") — combina com a data,
    // no fuso BRT (-03:00), pra virar um instante real
    const requestedTime = new Date(`${data.date}T${data.requestedTime}:00-03:00`)
    if (isNaN(requestedTime.getTime())) throw new AppError('Data ou horário inválido', 400)
    const created = await createAdjustment({
      userId: (req as AuthRequest).userId,
      date: new Date(data.date),
      punchType: data.punchType as any,
      requestedTime,
      reason: data.reason,
    })
    await activity.adjustmentRequested((req as AuthRequest).userId, created.id)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

// vários horários do mesmo dia num pedido só (calendário do colaborador)
router.post('/day', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().trim().min(10, 'Explique o motivo com pelo menos 10 caracteres'),
      punches: z.array(z.object({
        punchType: createSchema.shape.punchType,
        requestedTime: createSchema.shape.requestedTime,
      })).min(1).max(4),
    }).parse(req.body)
    const userId = (req as AuthRequest).userId
    const created = await createDayAdjustments({ userId, ...data })
    for (const c of created) await activity.adjustmentRequested(userId, c.id)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.get('/my/month', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(req.query.month)
    res.json(await myMonth((req as AuthRequest).userId, month))
  } catch (e) { next(e) }
})

router.get('/my', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listMyAdjustments((req as AuthRequest).userId))
  } catch (e) { next(e) }
})

router.get('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await filterRowsByScope(req, await listAllAdjustments(req.query.status as string | undefined)))
  } catch (e) { next(e) }
})

router.patch('/:id/review', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status, reviewNote } = z.object({
      status: z.enum(['APPROVED', 'REJECTED']),
      reviewNote: z.string().optional(),
    }).parse(req.body)
    await assertOwnerInScope(req, () => prisma.timeAdjustment.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const result = await reviewAdjustment(req.params.id as string, (req as AuthRequest).userId, status as any, reviewNote)
    await activity.adjustmentReviewed((req as AuthRequest).userId, req.params.id as string)
    res.json(result)
  } catch (e) { next(e) }
})

export default router
