import { Router, Request, Response, NextFunction } from 'express'
import { z } from 'zod'
import { requireAuth, requireRole, AuthRequest } from '../auth/auth.middleware'
import { scopeUnit, assertUserInScope } from '../auth/scope'
import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { logActivity } from '../activities/activities.service'
import { calcular, Calendario, br, feriadosNacionais } from './ferias.rules'
import {
  montarPainel, feriadosLocais, garantirPeriodos, meuResumo, checarVacation, syncVacationsFromPeriod,
} from './ferias.service'

// Permissões: ADMIN e MANAGER programam férias (gestor só a própria unidade);
// ACCOUNTANT (contabilidade) vê tudo e só marca contabilidade avisada / aviso / pagamento.
const router = Router()
router.use(requireAuth)

const EDIT = ['ADMIN', 'MANAGER']
const VIEW = ['ADMIN', 'MANAGER', 'ACCOUNTANT']

const role = (req: Request) => (req as AuthRequest).userRole
const actor = (req: Request) => (req as AuthRequest).userId
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next) }

// contabilidade enxerga todas as unidades
async function unitFor(req: Request) {
  return role(req) === 'ACCOUNTANT' ? undefined : scopeUnit(req)
}
async function assertPeriodInScope(req: Request, periodId: string) {
  const p = await prisma.vacationPeriod.findUnique({ where: { id: periodId }, select: { userId: true } })
  if (!p) throw new AppError('Período não encontrado', 404)
  if (role(req) !== 'ACCOUNTANT') await assertUserInScope(req, p.userId)
  return p
}

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida')
const dataOpc = dataIso.nullable().optional().or(z.literal('').transform(() => null))
const dt = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00.000Z`) : null)

router.get('/painel', requireRole(...VIEW), wrap(async (req, res) => {
  const unit = (await unitFor(req)) ?? (req.query.unit as string | undefined)
  res.json(await montarPainel({ unit, includeInactive: req.query.inativos === '1' }))
}))

// Funcionário: o próprio saldo
router.get('/meu', wrap(async (req, res) => {
  res.json(await meuResumo(actor(req)))
}))

// Checagem das regras de um registro de férias do RH antes de aprovar
router.get('/checar/:vacationId', requireRole(...EDIT), wrap(async (req, res) => {
  const v = await prisma.vacation.findUnique({ where: { id: req.params.vacationId as string }, select: { userId: true } })
  if (!v) throw new AppError('Férias não encontradas', 404)
  await assertUserInScope(req, v.userId)
  res.json(await checarVacation(req.params.vacationId as string))
}))

// ---------- períodos ----------
const parcela = z.object({
  id: z.string().optional(),
  inicio: dataIso,
  dias: z.number().int().min(1).max(30),
  aprovada: z.boolean().default(false),
  contabAvisadaEm: dataOpc,
  colabAvisadoEm: dataOpc,
  pagoEm: dataOpc,
})
const periodo = z.object({
  aqInicio: dataIso,
  aqFim: dataIso,
  faltas: z.number().int().min(0).default(0),
  jaTirados: z.number().int().min(0).max(30).default(0),
  abono: z.number().int().min(0).max(10).default(0),
  abonoPedidoEm: dataOpc,
  observacoes: z.string().optional().nullable(),
  parcelas: z.array(parcela).max(3).default([]),
})

router.post('/periodos/simular', requireRole(...VIEW), wrap(async (req, res) => {
  const b = periodo.parse(req.body.periodo)
  const unidade = String(req.body.unidade || 'Natal')
  const cal = new Calendario(await feriadosLocais(), unidade)
  res.json(calcular({
    ...b, abonoPedidoEm: b.abonoPedidoEm ?? null,
    parcelas: b.parcelas.map(p => ({ ...p, contabAvisadaEm: p.contabAvisadaEm ?? null, colabAvisadoEm: p.colabAvisadoEm ?? null, pagoEm: p.pagoEm ?? null })),
  }, cal))
}))

function dadosPeriodo(b: z.infer<typeof periodo>) {
  return {
    acqStart: dt(b.aqInicio)!, acqEnd: dt(b.aqFim)!, absences: b.faltas, alreadyTaken: b.jaTirados, abono: b.abono,
    abonoRequestedAt: dt(b.abonoPedidoEm), notes: b.observacoes || null,
  }
}
function dadosParcela(p: z.infer<typeof parcela>) {
  return {
    start: dt(p.inicio)!, days: p.dias, approved: p.aprovada,
    accountingNotifiedAt: dt(p.contabAvisadaEm), employeeNotifiedAt: dt(p.colabAvisadoEm), paidAt: dt(p.pagoEm),
  }
}

// período aquisitivo extra (histórico anterior à admissão registrada)
router.post('/colaboradores/:userId/periodos', requireRole(...EDIT), wrap(async (req, res) => {
  const userId = req.params.userId as string
  await assertUserInScope(req, userId)
  const b = periodo.parse(req.body)
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } })
  if (!u) throw new AppError('Funcionário não encontrado', 404)
  const p = await prisma.vacationPeriod.create({ data: { ...dadosPeriodo(b), userId } })
  await logActivity({ actorId: actor(req), targetUserId: userId, category: 'FERIAS', action: 'FERIAS_PERIODO_CRIADO', entityId: p.id,
    summary: `Criou o período aquisitivo ${br(b.aqInicio)}–${br(b.aqFim)} de ${u.name}` })
  res.status(201).json({ id: p.id })
}))

router.put('/periodos/:id', requireRole(...EDIT), wrap(async (req, res) => {
  const id = req.params.id as string
  await assertPeriodInScope(req, id)
  const b = periodo.parse(req.body)
  const atual = await prisma.vacationPeriod.findUniqueOrThrow({ where: { id }, include: { user: { select: { name: true } }, installments: true } })
  const manter = b.parcelas.filter(p => p.id && atual.installments.some(x => x.id === p.id))
  const removidas = atual.installments.filter(x => !manter.some(p => p.id === x.id))
  await prisma.$transaction(async tx => {
    await tx.vacationPeriod.update({ where: { id }, data: dadosPeriodo(b) })
    await tx.vacationInstallment.deleteMany({ where: { id: { in: removidas.map(x => x.id) } } })
    for (const p of manter) await tx.vacationInstallment.update({ where: { id: p.id }, data: dadosParcela(p) })
    for (const p of b.parcelas.filter(p => !manter.includes(p))) await tx.vacationInstallment.create({ data: { ...dadosParcela(p), periodId: id } })
    await syncVacationsFromPeriod(id, removidas.map(x => x.vacationId).filter((v): v is string => !!v), tx)
  })
  const partes = b.parcelas.map(p => `${br(p.inicio)} (${p.dias}d${p.aprovada ? '' : ', a aprovar'})`).join(', ') || 'sem datas'
  await logActivity({ actorId: actor(req), targetUserId: atual.userId, category: 'FERIAS', action: 'FERIAS_PERIODO_ATUALIZADO', entityId: id,
    summary: `Atualizou as férias de ${atual.user.name}, período ${br(b.aqInicio)}: ${partes}` })
  res.json({ ok: true })
}))

router.delete('/periodos/:id', requireRole(...EDIT), wrap(async (req, res) => {
  const id = req.params.id as string
  await assertPeriodInScope(req, id)
  const p = await prisma.vacationPeriod.findUniqueOrThrow({ where: { id }, include: { user: { select: { name: true } }, installments: true } })
  const vacIds = p.installments.map(x => x.vacationId).filter((v): v is string => !!v)
  await prisma.$transaction([
    prisma.vacationPeriod.delete({ where: { id } }),
    prisma.vacation.deleteMany({ where: { id: { in: vacIds } } }),
  ])
  await logActivity({ actorId: actor(req), targetUserId: p.userId, category: 'FERIAS', action: 'FERIAS_PERIODO_EXCLUIDO', entityId: id,
    summary: `Excluiu o período aquisitivo ${br(p.acqStart.toISOString().slice(0, 10))} de ${p.user.name}` })
  res.json({ ok: true })
}))

// Marcar contabilidade avisada / colaborador avisado / pago (contabilidade também pode) ou aprovar (só gestão)
const CAMPOS = { contabAvisadaEm: 'accountingNotifiedAt', colabAvisadoEm: 'employeeNotifiedAt', pagoEm: 'paidAt' } as const
router.patch('/parcelas/:id', requireRole(...VIEW), wrap(async (req, res) => {
  const b = z.object({ campo: z.enum(['contabAvisadaEm', 'colabAvisadoEm', 'pagoEm', 'aprovada']), data: dataOpc, valor: z.boolean().optional() }).parse(req.body)
  if (b.campo === 'aprovada' && !EDIT.includes(role(req))) throw new AppError('Sem permissão', 403)
  const inst = await prisma.vacationInstallment.findUnique({ where: { id: req.params.id as string } })
  if (!inst) throw new AppError('Parcela não encontrada', 404)
  const per = await assertPeriodInScope(req, inst.periodId)
  const data = b.campo === 'aprovada' ? { approved: !!b.valor } : { [CAMPOS[b.campo]]: dt(b.data) }
  const p = await prisma.vacationInstallment.update({ where: { id: inst.id }, data, include: { period: { include: { user: { select: { name: true } } } } } })
  if (b.campo === 'aprovada') await syncVacationsFromPeriod(inst.periodId, [])
  const nomes = { contabAvisadaEm: 'contabilidade avisada', colabAvisadoEm: 'colaborador avisado', pagoEm: 'pagamento feito', aprovada: 'aprovada' }
  const desfeito = b.campo === 'aprovada' ? !b.valor : !b.data
  await logActivity({ actorId: actor(req), targetUserId: per.userId, category: 'FERIAS', action: 'FERIAS_PARCELA_MARCADA', entityId: inst.id,
    summary: `${desfeito ? 'Desmarcou' : 'Marcou'} "${nomes[b.campo]}" nas férias de ${p.period.user.name} (${br(p.start.toISOString().slice(0, 10))})` })
  res.json({ ok: true })
}))

router.get('/feriados-nacionais', requireRole(...VIEW), wrap(async (req, res) => {
  const ano = Number(req.query.ano) || new Date().getFullYear()
  res.json(feriadosNacionais(ano))
}))

// Cargo do colaborador (o resto do cadastro fica em Funcionários)
router.patch('/colaboradores/:userId', requireRole(...EDIT), wrap(async (req, res) => {
  const userId = req.params.userId as string
  await assertUserInScope(req, userId)
  const b = z.object({ cargo: z.string().trim().max(80).nullable() }).parse(req.body)
  await prisma.user.update({ where: { id: userId }, data: { jobTitle: b.cargo || null } })
  await garantirPeriodos([userId])
  res.json({ ok: true })
}))

export default router
