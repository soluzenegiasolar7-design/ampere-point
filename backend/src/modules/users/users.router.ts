import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { listUsers, createUser, updateUser, getUser } from './users.service'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { AppError } from '../../shared/errors/AppError'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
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
    // gestor só enxerga a própria unidade, mesmo que peça outra
    res.json(await listUsers((await scopeUnit(req)) ?? unitStr, includeInactive, includeToken))
  } catch (e) { next(e) }
})

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((req as AuthRequest).userRole === 'MANAGER') await assertUserInScope(req, req.params.id as string)
    res.json(await getUser(req.params.id as string))
  } catch (e) { next(e) }
})

const createSchema = z.object({
  name: z.string().min(2),
  email: z.string().min(3).refine(v => v.includes('@'), { message: 'Email deve conter @' }),
  password: z.string().min(6),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE', 'ACCOUNTANT']).optional(),
  unit: z.string().optional(),
  phone: z.string().optional(),
  cpf: z.string().optional(),
  pis: z.string().optional(),
  hireDate: z.string().optional(),
  birthDate: z.string().nullable().optional(),
  jobTitle: z.string().max(80).nullable().optional(),
  contractHours: z.number().positive().optional(),
})

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE', 'ACCOUNTANT']).optional(),
  unit: z.string().optional(),
  phone: z.string().optional(),
  cpf: z.string().optional(),
  pis: z.string().optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
  hireDate: z.string().optional(),
  birthDate: z.string().nullable().optional(),
  jobTitle: z.string().max(80).nullable().optional(),
  terminationDate: z.string().nullable().optional(),
  contractHours: z.number().positive().optional(),
})

router.post('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = createSchema.parse(req.body)
    const scope = await getScope(req)
    if ((req as AuthRequest).userRole !== 'ADMIN' && (data.role === 'ADMIN' || data.role === 'ACCOUNTANT')) throw new AppError('Só um administrador pode cadastrar administradores ou a contabilidade', 403)
    if (!scope.all) {
      if (data.unit && data.unit !== scope.unit) throw new AppError(`Você só pode cadastrar pessoas da sua unidade (${scope.unit})`, 403)
      data.unit = scope.unit
    }
    const created = await createUser(data)
    await activity.userCreated((req as AuthRequest).userId, created)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.patch('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = updateSchema.parse(req.body)
    if ((req as AuthRequest).userRole !== 'ADMIN') {
      await assertUserInScope(req, req.params.id as string)
      const target = await prisma.user.findUnique({ where: { id: req.params.id as string }, select: { role: true } })
      if (target?.role === 'ADMIN' || data.role === 'ADMIN' || target?.role === 'ACCOUNTANT' || data.role === 'ACCOUNTANT') throw new AppError('Só um administrador pode editar administradores ou a contabilidade', 403)
      const scope = await getScope(req)
      if (!scope.all && data.unit && data.unit !== scope.unit) throw new AppError(`Você só pode manter pessoas na sua unidade (${scope.unit})`, 403)
    }
    const before = await prisma.user.findUnique({ where: { id: req.params.id as string }, select: { isActive: true, name: true, role: true, unit: true, phone: true, cpf: true, pis: true, hireDate: true, contractHours: true } })
    const updated = await updateUser(req.params.id as string, data)
    if (before) await activity.userUpdated((req as AuthRequest).userId, req.params.id as string, data, before)
    res.json(updated)
  } catch (e) { next(e) }
})

export default router
