import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { activity } from '../activities/activities.service'
import { prisma } from '../../config/database'
import {
  listAudits, getAudit, openAudit, reanalyzeAudit, reviewFinding, closeAudit, deleteAudit,
} from './punch-audits.service'

const router = Router()
router.use(requireAuth, requireRole('ADMIN', 'MANAGER'))

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato AAAA-MM-DD')

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status, userId } = z.object({
      status: z.enum(['OPEN', 'CLOSED']).optional(),
      userId: z.string().optional(),
    }).parse(req.query)
    if (userId) await assertUserInScope(req, userId)
    res.json(await filterRowsByScope(req, await listAudits({ status, userId })))
  } catch (e) { next(e) }
})

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z.object({ userId: z.string().min(1), periodStart: dateKey, periodEnd: dateKey }).parse(req.body)
    await assertUserInScope(req, data.userId)
    const opened = await openAudit({ ...data, openedBy: (req as AuthRequest).userId })
    await activity.audit((req as AuthRequest).userId, 'AUDITORIA_ABERTA', opened, ` (${opened.findings.length} item(ns) apontado(s))`)
    res.status(201).json(opened)
  } catch (e) { next(e) }
})

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertOwnerInScope(req, () => prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    res.json(await getAudit(req.params.id as string))
  } catch (e) { next(e) }
})

router.post('/:id/reanalyze', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertOwnerInScope(req, () => prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const result = await reanalyzeAudit(req.params.id as string)
    await activity.audit((req as AuthRequest).userId, 'AUDITORIA_REANALISADA', result)
    res.json(result)
  } catch (e) { next(e) }
})

router.patch('/:id/findings/:findingId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertOwnerInScope(req, () => prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const { status, note } = z.object({
      status: z.enum(['PENDING', 'JUSTIFIED', 'IRREGULAR']),
      note: z.string().max(1000).optional(),
    }).parse(req.body)
    const finding = await reviewFinding(req.params.id as string, req.params.findingId as string, (req as AuthRequest).userId, status, note)
    const audit = await prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } })
    if (audit) await activity.auditFinding((req as AuthRequest).userId, audit.userId, req.params.id as string, finding)
    res.json(finding)
  } catch (e) { next(e) }
})

router.post('/:id/close', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertOwnerInScope(req, () => prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const { conclusion } = z.object({
      conclusion: z.string().trim().min(10, 'Escreva um parecer com pelo menos 10 caracteres').max(4000),
    }).parse(req.body)
    const closed = await closeAudit(req.params.id as string, (req as AuthRequest).userId, conclusion)
    await activity.audit((req as AuthRequest).userId, 'AUDITORIA_CONCLUIDA', closed)
    res.json(closed)
  } catch (e) { next(e) }
})

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertOwnerInScope(req, () => prisma.punchAudit.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const before = await prisma.punchAudit.findUnique({ where: { id: req.params.id as string } })
    const result = await deleteAudit(req.params.id as string)
    if (before) await activity.audit((req as AuthRequest).userId, 'AUDITORIA_EXCLUIDA', before)
    res.json(result)
  } catch (e) { next(e) }
})

export default router
