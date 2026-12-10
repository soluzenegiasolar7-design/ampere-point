import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { activity } from '../activities/activities.service'
import { prisma } from '../../config/database'
import { listHolidays, createHoliday, deleteHoliday } from './holidays.service'

const router = Router()
router.use(requireAuth)

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { year } = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }).parse(req.query)
    res.json(await listHolidays(year))
  } catch (e) { next(e) }
})

router.post('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato AAAA-MM-DD'),
      name: z.string().trim().min(2, 'Informe o nome do feriado').max(120),
      type: z.enum(['FERIADO', 'FACULTATIVO']).default('FERIADO'),
      unit: z.string().trim().min(1).nullable().optional(),
    }).parse(req.body)
    const created = await createHoliday({ ...data, unit: data.unit ?? null, createdBy: (req as AuthRequest).userId })
    await activity.holiday((req as AuthRequest).userId, true, created)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.delete('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const before = await prisma.holiday.findUnique({ where: { id: req.params.id as string } })
    const result = await deleteHoliday(req.params.id as string)
    if (before) await activity.holiday((req as AuthRequest).userId, false, before)
    res.json(result)
  } catch (e) { next(e) }
})

export default router
