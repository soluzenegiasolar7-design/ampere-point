import { Router, Request, Response, NextFunction } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { getScope, scopeUnit, assertUserInScope, filterRowsByScope, assertOwnerInScope, allowedUserIds } from '../auth/scope'
import { prisma } from '../../config/database'
import { activity } from '../activities/activities.service'
import { AppError } from '../../shared/errors/AppError'
import { createAbsence, listMyAbsences, listAllAbsences, listUserAbsences, reviewAbsence, getAbsenceAttachment } from './absences.service'

const router = Router()
router.use(requireAuth)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } })

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

const createSchema = z.object({
  userId: z.string().optional(),
  date: z.string(),
  endDate: z.string().optional(),
  type: z.enum(['FALTA', 'ATESTADO', 'ABONADA']).default('FALTA'),
  reason: z.string().optional(),
  partial: z.enum(['MANHA', 'TARDE', 'HORARIO']).optional(),
  startTime: z.string().regex(HHMM, 'Hora inválida').optional(),
  endTime: z.string().regex(HHMM, 'Hora inválida').optional(),
})

const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
}

router.post('/', upload.single('attachment'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const auth = req as AuthRequest
    const data = createSchema.parse(req.body)
    const isManager = ['ADMIN', 'MANAGER'].includes(auth.userRole)
    const targetUserId = isManager && data.userId ? data.userId : auth.userId
    // Funcionário envia atestado (com documento) ou avisa falta (com motivo); abonar é decisão do gestor.
    const type = isManager || data.type === 'FALTA' ? data.type : 'ATESTADO'
    if (!isManager && type === 'ATESTADO' && !req.file) throw new AppError('Anexe a foto ou o PDF do atestado', 400)
    if (!isManager && type === 'FALTA' && !data.reason?.trim()) throw new AppError('Informe o motivo da falta', 400)
    const fileExt = req.file?.originalname.split('.').pop()?.toLowerCase() ?? ''
    if (req.file && !ALLOWED_MIME.includes(req.file.mimetype) && !MIME_BY_EXT[fileExt]) {
      throw new AppError('Formato não aceito. Envie foto (JPG, PNG, HEIC) ou PDF', 400)
    }
    if (targetUserId !== auth.userId) await assertUserInScope(req, targetUserId)
    const created = await createAbsence({
      userId: targetUserId,
      date: new Date(data.date),
      endDate: data.endDate ? new Date(data.endDate) : null,
      type,
      partial: data.partial, startTime: data.startTime, endTime: data.endTime,
      // lançado pelo gestor/RH já vale; do colaborador, atestado é abonado direto e falta aguarda aprovação
      approvedBy: isManager ? auth.userId : undefined,
      autoApprove: !isManager && type === 'ATESTADO',
      reason: data.reason,
      attachmentData: req.file?.buffer,
      attachmentName: req.file?.originalname,
    })
    await activity.absenceCreated(auth.userId, created.id)
    res.status(201).json(created)
  } catch (e) { next(e) }
})

router.get('/my', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listMyAbsences((req as AuthRequest).userId))
  } catch (e) { next(e) }
})

router.get('/:id/attachment', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((req as AuthRequest).userRole === 'MANAGER') await assertOwnerInScope(req, () => prisma.absence.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const auth = req as AuthRequest
    const file = await getAbsenceAttachment(req.params.id as string, auth.userId, auth.userRole)
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream')
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.name)}"`)
    res.send(file.data)
  } catch (e) { next(e) }
})

router.get('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await filterRowsByScope(req, await listAllAbsences(req.query.status as string | undefined)))
  } catch (e) { next(e) }
})

router.get('/user/:userId', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertUserInScope(req, req.params.userId as string)
    res.json(await listUserAbsences(req.params.userId as string))
  } catch (e) { next(e) }
})

router.patch('/:id/review', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { status, reviewNote } = z.object({
      status: z.enum(['APPROVED', 'REJECTED']),
      reviewNote: z.string().optional(),
    }).parse(req.body)
    await assertOwnerInScope(req, () => prisma.absence.findUnique({ where: { id: req.params.id as string }, select: { userId: true } }))
    const result = await reviewAbsence(req.params.id as string, (req as AuthRequest).userId, status as any, reviewNote)
    await activity.absenceReviewed((req as AuthRequest).userId, req.params.id as string)
    res.json(result)
  } catch (e) { next(e) }
})

export default router
