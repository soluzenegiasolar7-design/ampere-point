import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import multer from 'multer'
import { SignedDocKind } from '@prisma/client'
import { requireAuth, requireAuthPhoto, requireRole, AuthRequest } from '../auth/auth.middleware'
import { assertUserInScope, scopeUnit } from '../auth/scope'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import {
  getActiveSignature, saveSignature, listMyDocuments, getOriginalPdf, signDocument, teamStatus, verifyCode, docLabel,
  yearStatus, yearPdf, KIND_LABEL,
} from './signatures.service'

const router = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } })

const isManager = (req: Request) => ['ADMIN', 'MANAGER'].includes((req as AuthRequest).userRole)
const sendPdf = (res: Response, bytes: Uint8Array, name: string) => {
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="${name.normalize('NFD').replace(/[^\w.-]+/g, '-')}"`)
  res.setHeader('Cache-Control', 'private, no-store')
  res.send(Buffer.from(bytes))
}
const sendImage = (res: Response, bytes: Uint8Array) => {
  const b = Buffer.from(bytes)
  res.setHeader('Content-Type', b[0] === 0x89 ? 'image/png' : 'image/jpeg')
  res.setHeader('Cache-Control', 'private, no-store')
  res.send(b)
}
const docParams = (req: Request) => z.object({
  kind: z.enum(['HOLERITE', 'ESPELHO_PONTO']),
  year: z.coerce.number().int().min(2020).max(2100),
  month: z.coerce.number().int().min(1).max(12),
}).parse(req.params)

// ── público: confere um código de verificação impresso no PDF
router.get('/verify/:code', async (req: Request, res: Response, next: NextFunction) => {
  try { res.json(await verifyCode(String(req.params.code))) } catch (e) { next(e) }
})

// ── arquivos (abrem direto no navegador, token na URL como as fotos do ponto)
router.get('/my/signature/image', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const s = await getActiveSignature((req as AuthRequest).userId)
    if (!s) { res.status(404).end(); return }
    sendImage(res, s.imageData)
  } catch (e) { next(e) }
})

router.get('/my/documents/:kind/:year/:month/original', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { kind, year, month } = docParams(req)
    sendPdf(res, await getOriginalPdf((req as AuthRequest).userId, kind as SignedDocKind, year, month), `${docLabel(kind as SignedDocKind, month, year)}.pdf`)
  } catch (e) { next(e) }
})

router.get('/documents/:id/pdf', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const d = await prisma.signedDocument.findUnique({ where: { id: req.params.id as string }, select: { userId: true, kind: true, month: true, year: true, signedPdf: true } })
    if (!d) throw new AppError('Documento não encontrado', 404)
    if (d.userId !== (req as AuthRequest).userId) {
      if (!isManager(req)) throw new AppError('Acesso negado', 403)
      await assertUserInScope(req, d.userId)
    }
    sendPdf(res, d.signedPdf, `${docLabel(d.kind, d.month, d.year)} - assinado.pdf`)
  } catch (e) { next(e) }
})

router.get('/documents/:id/selfie', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isManager(req)) throw new AppError('Acesso negado', 403)
    const d = await prisma.signedDocument.findUnique({ where: { id: req.params.id as string }, select: { userId: true, selfieData: true } })
    if (!d) { res.status(404).end(); return }
    await assertUserInScope(req, d.userId)
    sendImage(res, d.selfieData)
  } catch (e) { next(e) }
})

router.get('/user/:userId/year/:year/:kind/pdf', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isManager(req)) throw new AppError('Acesso negado', 403)
    const { kind, year } = z.object({ kind: z.enum(['HOLERITE', 'ESPELHO_PONTO']), year: z.coerce.number().int().min(2020).max(2100) }).parse(req.params)
    await assertUserInScope(req, req.params.userId as string)
    const u = await prisma.user.findUnique({ where: { id: req.params.userId as string }, select: { name: true } })
    if (!u) throw new AppError('Funcionário não encontrado', 404)
    const r = await yearPdf(req.params.userId as string, year, kind as SignedDocKind)
    res.setHeader('X-Signed-Count', String(r.signedCount))
    res.setHeader('X-Unsigned-Count', String(r.unsignedCount))
    sendPdf(res, r.bytes, `${KIND_LABEL[kind as SignedDocKind]} ${year} - ${u.name}.pdf`)
  } catch (e) { next(e) }
})

router.get('/user/:userId/signature/:which', requireAuthPhoto, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isManager(req)) throw new AppError('Acesso negado', 403)
    await assertUserInScope(req, req.params.userId as string)
    const s = await getActiveSignature(req.params.userId as string)
    if (!s) { res.status(404).end(); return }
    sendImage(res, req.params.which === 'source' ? s.sourcePhoto : s.imageData)
  } catch (e) { next(e) }
})

router.use(requireAuth)

// ── funcionário
router.get('/my/signature', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const s = await getActiveSignature((req as AuthRequest).userId)
    res.json({ signature: s ? { id: s.id, createdAt: s.createdAt, autoChosen: s.autoChosen, candidates: s.candidates, chosenIndex: s.chosenIndex } : null })
  } catch (e) { next(e) }
})

router.post('/my/signature', upload.fields([{ name: 'image', maxCount: 1 }, { name: 'source', maxCount: 1 }]), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined
    const image = files?.image?.[0]?.buffer, source = files?.source?.[0]?.buffer
    if (!image || !source) throw new AppError('Envie a assinatura escolhida e a foto do papel', 400)
    const f = z.object({
      candidates: z.coerce.number().int().min(1).max(10),
      chosenIndex: z.coerce.number().int().min(0).max(9),
      autoChosen: z.enum(['true', 'false']).transform(v => v === 'true'),
    }).parse(req.body)
    res.status(201).json(await saveSignature((req as AuthRequest).userId, { image, source, ...f }))
  } catch (e) { next(e) }
})

router.get('/my/documents', async (req: Request, res: Response, next: NextFunction) => {
  try { res.json(await listMyDocuments((req as AuthRequest).userId)) } catch (e) { next(e) }
})

router.post('/my/documents/:kind/:year/:month/sign', upload.single('selfie'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { kind, year, month } = docParams(req)
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()
    res.status(201).json(await signDocument((req as AuthRequest).userId, kind as SignedDocKind, year, month, {
      selfie: req.file?.buffer as Buffer,
      ip: fwd || req.ip || null,
      userAgent: req.headers['user-agent'] ?? null,
      ...z.object({
        latitude: z.coerce.number().min(-90).max(90).optional(),
        longitude: z.coerce.number().min(-180).max(180).optional(),
        accuracy: z.coerce.number().min(0).optional(),
      }).parse(req.body),
    }))
  } catch (e) { next(e) }
})

// ── gestor: visão do ano inteiro, mês a mês
router.get('/year', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { year, kind } = z.object({
      year: z.coerce.number().int().min(2020).max(2100),
      kind: z.enum(['HOLERITE', 'ESPELHO_PONTO']).default('ESPELHO_PONTO'),
    }).parse(req.query)
    res.json(await yearStatus(year, kind as SignedDocKind, await scopeUnit(req)))
  } catch (e) { next(e) }
})

// ── gestor: quem assinou no mês
router.get('/status', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query)
    const [y, m] = month.split('-').map(Number)
    res.json(await teamStatus(y, m, await scopeUnit(req)))
  } catch (e) { next(e) }
})

export default router
