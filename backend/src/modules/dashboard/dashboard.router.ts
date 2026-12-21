import { Router, Request, Response, NextFunction } from 'express'
import { requireAuth, requireRole } from '../auth/auth.middleware'
import { scopeUnit } from '../auth/scope'
import { getOverview } from './dashboard.service'

const router = Router()
router.use(requireAuth)

// Painel do gestor: gestor de unidade só vê a própria unidade
router.get('/overview', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const unit = req.query.unit as string | undefined
    res.json(await getOverview((await scopeUnit(req)) ?? unit))
  } catch (e) { next(e) }
})

export default router
