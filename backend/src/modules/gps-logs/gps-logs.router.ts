import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { getTrailByDate, getTrailByRange, getTodayTrail, savePoints } from './gps-logs.service'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'

const router = Router()
router.use(requireAuth)

const bulkSchema = z.array(z.object({
  latitude:  z.number(),
  longitude: z.number(),
  accuracy:  z.number().optional(),
  speed:     z.number().optional(),
  timestamp: z.string().datetime(),
})).max(5000)

// sync offline: recebe lote de coordenadas com timestamps reais
router.post('/bulk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as AuthRequest).userId
    const logs = bulkSchema.parse(req.body)

    const inserted = await savePoints(userId, logs.map(l => ({
      latitude:  l.latitude,
      longitude: l.longitude,
      accuracy:  l.accuracy,
      speed:     l.speed,
      timestamp: new Date(l.timestamp),
    })))

    res.json({ synced: logs.length, inserted })
  } catch (e) { next(e) }
})

router.get('/trail/today', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getTodayTrail((req as AuthRequest).userId))
  } catch (e) { next(e) }
})

router.get('/trail/:userId', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const uid      = req.params.userId as string
    await assertUserInScope(req, uid)
    const dateFrom = String(Array.isArray(req.query.dateFrom) ? req.query.dateFrom[0] : (req.query.dateFrom || ''))
    const dateTo   = String(Array.isArray(req.query.dateTo)   ? req.query.dateTo[0]   : (req.query.dateTo   || ''))
    const dateStr  = String(Array.isArray(req.query.date)     ? req.query.date[0]     : (req.query.date     || ''))
    if (dateFrom && dateTo) {
      res.json(await getTrailByRange(uid, dateFrom, dateTo))
    } else if (dateStr) {
      res.json(await getTrailByDate(uid, dateStr))
    } else {
      res.json(await getTodayTrail(uid))
    }
  } catch (e) { next(e) }
})

export default router
