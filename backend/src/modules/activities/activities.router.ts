import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { AppError } from '../../shared/errors/AppError'
import { listActivities } from './activities.service'

const router = Router()
router.use(requireAuth, requireRole('ADMIN', 'MANAGER'))

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = z.object({
      userId: z.string().optional(),
      category: z.enum(['SOLICITACOES', 'PONTO', 'BANCO', 'HOLERITE', 'FERIADO', 'AUDITORIA', 'CADASTRO', 'FERIAS']).optional(),
      from: dateKey.optional(),
      to: dateKey.optional(),
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(200).optional(),
    }).parse(req.query)
    if (q.userId) await assertUserInScope(req, q.userId)
    const ids = await allowedUserIds(req)
    res.json(await listActivities({ ...q, scopeIds: ids ? [...ids] : undefined }))
  } catch (e) { next(e) }
})

export default router
