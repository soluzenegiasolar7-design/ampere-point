import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { listUsers, createUser, updateUser, getUser } from './users.service'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { activity } from '../activities/activities.service'
import { prisma } from '../../config/database'

const router = Router()
router.use(requireAuth)

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const unit = req.query.unit as string | undefined
    const unitStr = Array.isArray(unit) ? unit[0] : unit
    const includeInactive = req.query.includeInactive === 'true'
    const callerRole = (req as AuthRequest).userRole
    const includeToken = ['ADMIN', 'MANAGER'].includes(callerRole)
    res.json(await listUsers(unitStr, includeInactive, includeToken))
  } catch (e) { next(e) }
})

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getUser(req.params.id as string))
  } catch (e) { next(e) }
})

const createSchema = z.object({
  name: z.string().min(2),
  email: z.string().min(3).refine(v => v.includes('@'), { message: 'Email deve conter @' }),
  password: z.string().min(6),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']).optional(),
  unit: z.string().optional(),
  phone: z.string().optional(),
  cpf: z.string().optional(),
  pis: z.string().optional(),
  hireDate: z.string().optional(),
  contractHours: z.number().positive().optional(),
})

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']).optional(),
  unit: z.string().optional(),
  phone: z.string().optional(),
  cpf: z.string().optional(),
  pis: z.string().optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
  hireDate: z.string().optional(),
  contractHours: z.number().positive().optional(),
})

router.post('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createSchema.parse(req.body)
    const created = await createUser(data)
    await activity.userCreated((req as AuthRequest).userId, created)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.patch('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = updateSchema.parse(req.body)
    const before = await prisma.user.findUnique({ where: { id: req.params.id as string }, select: { isActive: true, name: true, role: true, unit: true, phone: true, cpf: true, pis: true, hireDate: true, contractHours: true } })
    const updated = await updateUser(req.params.id as string, data)
    if (before) await activity.userUpdated((req as AuthRequest).userId, req.params.id as string, data, before)
    res.json(updated)
  } catch (e) { next(e) }
})

export default router
