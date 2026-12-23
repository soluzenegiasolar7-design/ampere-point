import { teamWhere } from '../auth/team-scope'
import crypto from 'crypto'
import { SignedDocKind } from '@prisma/client'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { logActivity } from '../activities/activities.service'
import { buildTimesheetPdf, stampSignedPdf, monthLabel } from './signatures.pdf'
import { reverseGeocode } from '../time-entries/time-entries.service'

const TZ = 'America/Recife'
const MAX_MONTHS = 6 // documentos dos últimos meses que aparecem para assinar
const pad = (n: number) => String(n).padStart(2, '0')

export const KIND_LABEL: Record<SignedDocKind, string> = { HOLERITE: 'Holerite', ESPELHO_PONTO: 'Espelho de ponto' }
export const docLabel = (kind: SignedDocKind, month: number, year: number) => `${KIND_LABEL[kind]} de ${monthLabel(month, year)}`

function currentMonth() {
  const [y, m] = new Date().toLocaleDateString('en-CA', { timeZone: TZ }).split('-').map(Number)
  return { year: y, month: m }
}

// meses já fechados (o mês atual ainda não tem espelho), do mais recente para trás
export function closedMonths(since: Date | null, count = MAX_MONTHS) {
  const { year, month } = currentMonth()
  const out: { year: number; month: number }[] = []
  let y = year, m = month
  for (let i = 0; i < count; i++) {
    m -= 1; if (m === 0) { m = 12; y -= 1 }
    if (since) {
      const sKey = since.getUTCFullYear() * 12 + since.getUTCMonth()
      if (y * 12 + (m - 1) < sKey) break
    }
    out.push({ year: y, month: m })
  }
  return out
}

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const b = crypto.randomBytes(8)
  const s = Array.from(b, x => A[x % A.length]).join('')
  return `${s.slice(0, 4)}-${s.slice(4)}`
}
const sha256 = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex')

// ───────────── Assinatura cadastrada ─────────────

export async function getActiveSignature(userId: string) {
  return prisma.userSignature.findFirst({ where: { userId, isActive: true }, orderBy: { createdAt: 'desc' } })
}

export async function saveSignature(userId: string, d: {
  image: Buffer; source: Buffer; candidates: number; chosenIndex: number; autoChosen: boolean
}) {
  if (!(d.image[0] === 0x89 && d.image[1] === 0x50)) throw new AppError('A assinatura precisa ser uma imagem PNG', 400)
  const had = await getActiveSignature(userId)
  const created = await prisma.$transaction(async tx => {
    await tx.userSignature.updateMany({ where: { userId, isActive: true }, data: { isActive: false } })
    return tx.userSignature.create({
      data: {
        userId, imageData: d.image as any, sourcePhoto: d.source as any,
        candidates: d.candidates, chosenIndex: d.chosenIndex, autoChosen: d.autoChosen,
      },
      select: { id: true, createdAt: true, autoChosen: true, candidates: true, chosenIndex: true },
    })
  })
  await logActivity({
    actorId: userId, targetUserId: userId, category: 'CADASTRO', action: had ? 'ASSINATURA_REFEITA' : 'ASSINATURA_CADASTRADA', entityId: created.id,
    summary: `${had ? 'Refez' : 'Cadastrou'} a assinatura (${d.candidates} assinatura(s) na foto; ${d.autoChosen ? 'escolhida a mais nítida automaticamente' : `escolheu a nº ${d.chosenIndex + 1}`})`,
  })
  return created
}

// ───────────── Documentos do mês ─────────────

async function originalDocument(userId: string, kind: SignedDocKind, year: number, month: number) {
  if (kind === 'HOLERITE') {
    const p = await prisma.payslip.findUnique({ where: { userId_month_year: { userId, month, year } } })
    if (!p) throw new AppError('O holerite deste mês ainda não foi enviado pelo RH', 404)
    return { bytes: new Uint8Array(p.fileData), payslipId: p.id }
  }
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { hireDate: true, createdAt: true } })
  if (!u) throw new AppError('Funcionário não encontrado', 404)
  if (!closedMonths(u.hireDate ?? u.createdAt, 120).some(x => x.year === year && x.month === month)) {
    throw new AppError('O espelho de ponto só fica disponível depois que o mês termina', 400)
  }
  return { bytes: await buildTimesheetPdf(userId, year, month), payslipId: null }
}

export async function getOriginalPdf(userId: string, kind: SignedDocKind, year: number, month: number) {
  return (await originalDocument(userId, kind, year, month)).bytes
}

export async function listMyDocuments(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { hireDate: true, createdAt: true } })
  if (!u) return []
  const months = closedMonths(u.hireDate ?? u.createdAt)
  const [payslips, signed] = await Promise.all([
    prisma.payslip.findMany({ where: { userId }, select: { id: true, month: true, year: true, fileData: true } }),
    prisma.signedDocument.findMany({ where: { userId }, select: { id: true, kind: true, month: true, year: true, signedAt: true, code: true, documentHash: true } }),
  ])
  // o holerite pode ter um mês que ainda não fechou (ex.: adiantamento) — entra também
  const keys = new Map<string, { year: number; month: number }>()
  for (const m of months) keys.set(`${m.year}-${m.month}`, m)
  for (const p of payslips) keys.set(`${p.year}-${p.month}`, { year: p.year, month: p.month })
  const sorted = [...keys.values()].sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month)).slice(0, MAX_MONTHS + 1)

  const out: any[] = []
  for (const { year, month } of sorted) {
    for (const kind of ['ESPELHO_PONTO', 'HOLERITE'] as SignedDocKind[]) {
      const s = signed.find(x => x.kind === kind && x.month === month && x.year === year)
      if (kind === 'ESPELHO_PONTO' && !months.some(m => m.year === year && m.month === month)) continue
      const p = kind === 'HOLERITE' ? payslips.find(x => x.month === month && x.year === year) : null
      if (kind === 'HOLERITE' && !p) continue
      const outdated = !!(s && p && s.documentHash !== sha256(new Uint8Array(p.fileData)))
      out.push({
        kind, month, year, label: docLabel(kind, month, year),
        status: !s ? 'PENDENTE' : outdated ? 'ATUALIZADO' : 'ASSINADO',
        signed: s ? { id: s.id, signedAt: s.signedAt, code: s.code } : null,
      })
    }
  }
  return out
}

export async function signDocument(userId: string, kind: SignedDocKind, year: number, month: number, d: {
  selfie: Buffer; ip: string | null; userAgent: string | null
  latitude?: number; longitude?: number; accuracy?: number
}) {
  if (!d.selfie?.length) throw new AppError('Tire a selfie para autorizar a assinatura', 400)
  if (d.latitude == null || d.longitude == null) throw new AppError('Ative a localização do celular para assinar — o local da assinatura fica registrado no documento', 400)
  const signature = await getActiveSignature(userId)
  if (!signature) throw new AppError('Cadastre sua assinatura antes de assinar documentos', 400)
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, cpf: true, unit: true } })
  if (!user) throw new AppError('Funcionário não encontrado', 404)

  const { bytes, payslipId } = await originalDocument(userId, kind, year, month)
  const hash = sha256(bytes)
  const existing = await prisma.signedDocument.findUnique({ where: { userId_kind_month_year: { userId, kind, month, year } } })
  if (existing && (kind === 'ESPELHO_PONTO' || existing.documentHash === hash)) {
    throw new AppError('Este documento já foi assinado', 409)
  }

  const code = newCode()
  const signedAt = new Date()
  const address = await reverseGeocode(d.latitude, d.longitude)
  let signedPdf: Uint8Array
  try {
    signedPdf = await stampSignedPdf(bytes, {
      documentLabel: docLabel(kind, month, year), name: user.name, cpf: user.cpf, unit: user.unit,
      signedAt, ip: d.ip, userAgent: d.userAgent?.slice(0, 160) ?? null, hash, code,
      location: { latitude: d.latitude, longitude: d.longitude, accuracy: d.accuracy ?? null, address },
      signaturePng: new Uint8Array(signature.imageData), selfie: new Uint8Array(d.selfie),
    })
  } catch (e) {
    console.error('[signatures] falha ao carimbar PDF:', e)
    throw new AppError('Não foi possível assinar este PDF. Avise o RH para reenviar o arquivo.', 422)
  }

  const data = {
    payslipId, signatureId: signature.id, selfieData: d.selfie as any, signedPdf: Buffer.from(signedPdf) as any,
    documentHash: hash, code, ip: d.ip, userAgent: d.userAgent?.slice(0, 300) ?? null, signedAt,
    latitude: d.latitude, longitude: d.longitude, accuracy: d.accuracy ?? null, address,
  }
  const doc = existing
    ? await prisma.signedDocument.update({ where: { id: existing.id }, data, select: { id: true, signedAt: true, code: true } })
    : await prisma.signedDocument.create({ data: { userId, kind, month, year, ...data }, select: { id: true, signedAt: true, code: true } })

  await logActivity({
    actorId: userId, targetUserId: userId, category: 'HOLERITE', action: 'DOCUMENTO_ASSINADO', entityId: doc.id,
    summary: `Assinou ${docLabel(kind, month, year).toLowerCase()}${existing ? ' (nova versão)' : ''} com selfie — código ${code}`,
  })
  return doc
}

// ───────────── Visão do gestor ─────────────

export async function teamStatus(year: number, month: number, unit?: string) {
  const users = await prisma.user.findMany({
    where: { role: 'EMPLOYEE', isActive: true, ...(unit ? { unit } : {}), ...(await teamWhere()) },
    select: { id: true, name: true, unit: true, hireDate: true, createdAt: true },
    orderBy: { name: 'asc' },
  })
  const ids = users.map(u => u.id)
  const [sigs, payslips, signed] = await Promise.all([
    prisma.userSignature.findMany({ where: { userId: { in: ids }, isActive: true }, select: { id: true, userId: true, createdAt: true, autoChosen: true, candidates: true } }),
    prisma.payslip.findMany({ where: { userId: { in: ids }, month, year }, select: { userId: true, fileData: true } }),
    prisma.signedDocument.findMany({ where: { userId: { in: ids }, month, year }, select: { id: true, userId: true, kind: true, signedAt: true, code: true, documentHash: true } }),
  ])
  return users.map(u => {
    const espelhoDue = closedMonths(u.hireDate ?? u.createdAt, 120).some(m => m.year === year && m.month === month)
    const p = payslips.find(x => x.userId === u.id)
    const sE = signed.find(x => x.userId === u.id && x.kind === 'ESPELHO_PONTO')
    const sH = signed.find(x => x.userId === u.id && x.kind === 'HOLERITE')
    const hStatus = !p ? 'SEM_HOLERITE' : !sH ? 'PENDENTE' : sH.documentHash !== sha256(new Uint8Array(p.fileData)) ? 'ATUALIZADO' : 'ASSINADO'
    return {
      userId: u.id, name: u.name, unit: u.unit,
      signature: sigs.find(s => s.userId === u.id) ?? null,
      espelho: { status: !espelhoDue ? 'NAO_SE_APLICA' : sE ? 'ASSINADO' : 'PENDENTE', doc: sE ? { id: sE.id, signedAt: sE.signedAt, code: sE.code } : null },
      holerite: { status: hStatus, doc: sH ? { id: sH.id, signedAt: sH.signedAt, code: sH.code } : null },
    }
  })
}

export async function verifyCode(code: string) {
  const d = await prisma.signedDocument.findUnique({
    where: { code: code.trim().toUpperCase() },
    select: { kind: true, month: true, year: true, signedAt: true, documentHash: true, userId: true },
  })
  if (!d) return { valid: false }
  const u = await prisma.user.findUnique({ where: { id: d.userId }, select: { name: true } })
  return { valid: true, document: docLabel(d.kind, d.month, d.year), name: u?.name ?? null, signedAt: d.signedAt, documentHash: d.documentHash }
}

// ───────────── Visão anual ─────────────

export async function yearStatus(year: number, kind: SignedDocKind, unit?: string) {
  const byMonth = await Promise.all(Array.from({ length: 12 }, (_, i) => teamStatus(year, i + 1, unit)))
  return byMonth[0].map(u => ({
    userId: u.userId, name: u.name, unit: u.unit, hasSignature: !!u.signature,
    months: byMonth.map((rows, i) => {
      const r = rows.find(x => x.userId === u.userId)!
      const s = kind === 'ESPELHO_PONTO' ? r.espelho : r.holerite
      return { month: i + 1, status: s.status, doc: s.doc }
    }),
  }))
}

// Junta num PDF só os documentos do ano: a versão assinada quando existe (e está em dia),
// senão o documento original ainda sem assinatura.
export async function yearPdf(userId: string, year: number, kind: SignedDocKind) {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  out.setTitle(`${KIND_LABEL[kind]} ${year}`)
  let signedCount = 0, unsignedCount = 0
  for (let m = 1; m <= 12; m++) {
    const signed = await prisma.signedDocument.findUnique({
      where: { userId_kind_month_year: { userId, kind, month: m, year } },
      select: { signedPdf: true, documentHash: true },
    })
    let bytes: Uint8Array | null = null
    let original: Uint8Array | null = null
    try { original = await getOriginalPdf(userId, kind, year, m) } catch { /* mês sem documento */ }
    if (signed && (kind === 'ESPELHO_PONTO' || (original && sha256(original) === signed.documentHash))) {
      bytes = new Uint8Array(signed.signedPdf); signedCount++
    } else if (original) {
      bytes = original; unsignedCount++
    }
    if (!bytes) continue
    try {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
      const pages = await out.copyPages(src, src.getPageIndices())
      pages.forEach(p => out.addPage(p))
    } catch (e) {
      console.error(`[signatures] não foi possível incluir ${kind} ${m}/${year}:`, e)
    }
  }
  if (out.getPageCount() === 0) throw new AppError(`Nenhum ${KIND_LABEL[kind].toLowerCase()} disponível em ${year}`, 404)
  return { bytes: await out.save(), signedCount, unsignedCount }
}
