import { teamWhere } from '../auth/team-scope'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { logActivity } from '../activities/activities.service'
import {
  calcular, Calendario, FeriadoLocal, PeriodoIn, Resultado, hojeBR, toIso, addDias, proximoAquisitivo, br, diffDias,
} from './ferias.rules'

// Controle de férias CLT dentro do Ampere Point.
// - Colaboradores = usuários com data de admissão (exceto contabilidade).
// - Cada parcela fica ligada a um registro de férias (Vacation), que é o que o
//   resto do sistema usa (auditoria de ponto, RH). As duas pontas ficam em sincronia.

const d = (x: Date | null | undefined) => (x ? toIso(x) : null)
const dateOnly = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

type Tx = Prisma.TransactionClient | typeof prisma

const STAFF_ROLES = ['ADMIN', 'MANAGER', 'EMPLOYEE'] as const

function staffWhere(unit?: string, includeInactive = false): Prisma.UserWhereInput {
  return {
    role: { in: [...STAFF_ROLES] },
    hireDate: { not: null },
    ...(includeInactive ? {} : { isActive: true }),
    ...(unit ? { unit } : {}),
  }
}

/** Feriados cadastrados no Ampere Point (só FERIADO; facultativo não bloqueia início de férias). */
export async function feriadosLocais(): Promise<FeriadoLocal[]> {
  const rows = await prisma.holiday.findMany({ where: { type: 'FERIADO' }, orderBy: { date: 'asc' } })
  return rows.map(h => ({ data: toIso(h.date), nome: h.name, recorrente: false, unidade: h.unit }))
}

/** Cria os períodos aquisitivos que já começaram e ainda não existem. */
export async function garantirPeriodos(userIds?: string[], hoje = hojeBR()) {
  const users = await prisma.user.findMany({
    where: { ...staffWhere(), ...(userIds ? { id: { in: userIds } } : {}) },
    select: { id: true, hireDate: true, vacationPeriods: { orderBy: { acqStart: 'desc' }, take: 1 } },
  })
  for (const u of users) {
    const last = u.vacationPeriods[0]
    let ultimo = last ? { aqInicio: toIso(last.acqStart), aqFim: toIso(last.acqEnd) } : null
    if (!ultimo) {
      ultimo = proximoAquisitivo(toIso(u.hireDate!))
      await criarPeriodo(u.id, ultimo)
    }
    let guarda = 0
    while (ultimo.aqFim < hoje && guarda++ < 40) {
      ultimo = proximoAquisitivo(addDias(ultimo.aqFim, 1))
      await criarPeriodo(u.id, ultimo)
    }
  }
}

async function criarPeriodo(userId: string, p: { aqInicio: string; aqFim: string }) {
  await prisma.vacationPeriod.upsert({
    where: { userId_acqStart: { userId, acqStart: dateOnly(p.aqInicio) } },
    update: {},
    create: { userId, acqStart: dateOnly(p.aqInicio), acqEnd: dateOnly(p.aqFim) },
  })
}

const periodInclude = { installments: { orderBy: { start: 'asc' as const } } }
type PeriodoDb = Prisma.VacationPeriodGetPayload<{ include: typeof periodInclude }>

export function paraEntrada(p: PeriodoDb): PeriodoIn {
  return {
    aqInicio: toIso(p.acqStart), aqFim: toIso(p.acqEnd), faltas: p.absences, jaTirados: p.alreadyTaken, abono: p.abono,
    abonoPedidoEm: d(p.abonoRequestedAt),
    parcelas: p.installments.map(x => ({
      id: x.id, inicio: toIso(x.start), dias: x.days, aprovada: x.approved,
      contabAvisadaEm: d(x.accountingNotifiedAt), colabAvisadoEm: d(x.employeeNotifiedAt), pagoEm: d(x.paidAt),
    })),
  }
}

export interface ItemAgenda {
  data: string
  tipo: 'CONTABILIDADE' | 'AVISO' | 'PAGAMENTO' | 'INICIO' | 'ABONO' | 'LIMITE' | 'PROGRAMAR'
  titulo: string
  detalhe: string
  colaboradorId: string
  periodoId: string
  parcelaId?: string
  campo?: 'contabAvisadaEm' | 'colabAvisadoEm' | 'pagoEm'
  atrasado: boolean
}

export async function montarPainel(opts: { unit?: string; includeInactive?: boolean } = {}) {
  const hoje = hojeBR()
  await garantirPeriodos(undefined, hoje)
  const locais = await feriadosLocais()
  const users = await prisma.user.findMany({
    where: { ...staffWhere(opts.unit, opts.includeInactive), ...(await teamWhere()) },
    orderBy: { name: 'asc' },
    select: {
      id: true, name: true, jobTitle: true, unit: true, hireDate: true, isActive: true,
      vacationPeriods: { orderBy: { acqStart: 'asc' }, include: periodInclude },
    },
  })
  const agenda: ItemAgenda[] = []

  const colaboradores = users.map(u => {
    const unidade = u.unit ?? 'Natal'
    const cal = new Calendario(locais, unidade)
    const periodos = u.vacationPeriods.map(p => {
      const entrada = paraEntrada(p)
      const calc = calcular(entrada, cal, hoje)
      if (u.isActive) agenda.push(...itensAgenda({ id: u.id, nome: u.name }, p.id, entrada, calc, hoje))
      return { id: p.id, ...entrada, observacoes: p.notes, calc }
    })
    const abertos = periodos.filter(p => !['CONCLUIDA', 'SEM_DIREITO'].includes(p.calc.situacao))
    const principal = [...abertos].sort((a, b) => peso(a.calc) - peso(b.calc) || a.aqInicio.localeCompare(b.aqInicio))[0]
    return {
      id: u.id, nome: u.name, cargo: u.jobTitle, gestor: null, unidade, admissao: toIso(u.hireDate!), ativo: u.isActive,
      periodos, principalId: principal?.id ?? null,
    }
  })
  agenda.sort((a, b) => a.data.localeCompare(b.data))
  return { hoje, colaboradores, agenda, feriados: locais }
}

const ORDEM = ['REVISAR', 'FORA_DO_PRAZO', 'VENCIDA', 'URGENTE', 'ATENCAO', 'A_APROVAR', 'NO_PRAZO', 'PROGRAMADA', 'EM_AQUISICAO']
function peso(c: Resultado) {
  return (c.erros.length ? -1 : 0) + ORDEM.indexOf(c.situacao) * 10
}

function itensAgenda(c: { id: string; nome: string }, periodoId: string, p: PeriodoIn, r: Resultado, hoje: string): ItemAgenda[] {
  const out: ItemAgenda[] = []
  const base = { colaboradorId: c.id, periodoId }
  r.parcelas.forEach((x, i) => {
    if (x.fim < hoje) return
    const parte = r.parcelas.length > 1 ? ` (parte ${i + 1})` : ''
    const det = `${c.nome} · ${x.dias} dias de ${br(x.inicio)} a ${br(x.fim)}${x.aprovada ? '' : ' · a aprovar'}`
    if (!x.contabAvisadaEm) out.push({ ...base, data: x.prazoContabilidade, tipo: 'CONTABILIDADE', titulo: `Avisar a contabilidade${parte}`, detalhe: det, parcelaId: x.id, campo: 'contabAvisadaEm', atrasado: hoje > x.prazoContabilidade })
    if (!x.colabAvisadoEm) out.push({ ...base, data: x.prazoAvisoColaborador, tipo: 'AVISO', titulo: `Entregar aviso de férias por escrito${parte}`, detalhe: det, parcelaId: x.id, campo: 'colabAvisadoEm', atrasado: hoje > x.prazoAvisoColaborador })
    if (!x.pagoEm) out.push({ ...base, data: x.prazoPagamento, tipo: 'PAGAMENTO', titulo: `Pagar férias + 1/3${p.abono ? ' + abono' : ''}${parte}`, detalhe: det, parcelaId: x.id, campo: 'pagoEm', atrasado: hoje > x.prazoPagamento })
    if (x.inicio >= hoje) out.push({ ...base, data: x.inicio, tipo: 'INICIO', titulo: `Início das férias${parte}`, detalhe: `${c.nome} · volta ${br(x.retorno)}`, parcelaId: x.id, atrasado: false })
  })
  if (r.direito && !p.abonoPedidoEm && r.prazoPedidoAbono >= hoje && diffDias(r.prazoPedidoAbono, hoje) <= 45) {
    out.push({ ...base, data: r.prazoPedidoAbono, tipo: 'ABONO', titulo: 'Último dia para o colaborador pedir abono (venda de até 1/3)', detalhe: c.nome, atrasado: false })
  }
  if (r.tirarAte && r.saldo > 0 && hoje > p.aqFim) {
    const programar = addDias(r.tirarAte, -45)
    out.push({ ...base, data: programar, tipo: 'PROGRAMAR', titulo: `Programar ${r.saldo} dias sem data e avisar a contabilidade`, detalhe: `${c.nome} · início até ${br(r.tirarAte)}`, atrasado: hoje > programar })
    out.push({ ...base, data: r.tirarAte, tipo: 'LIMITE', titulo: `Último dia para iniciar ${r.saldo} dias sem data`, detalhe: `${c.nome} · terminar até ${br(r.limite)}`, atrasado: hoje > r.tirarAte })
  }
  return out
}

// ---------------- cálculo de um período ----------------

export async function calendarioDe(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { unit: true } })
  return new Calendario(await feriadosLocais(), u?.unit ?? 'Natal')
}

async function carregarPeriodos(userId: string) {
  return prisma.vacationPeriod.findMany({ where: { userId }, orderBy: { acqStart: 'asc' }, include: periodInclude })
}

/** Resumo para o próprio funcionário: períodos abertos e saldo. */
export async function meuResumo(userId: string) {
  await garantirPeriodos([userId])
  const cal = await calendarioDe(userId)
  const hoje = hojeBR()
  const periodos = (await carregarPeriodos(userId)).map(p => {
    const c = calcular(paraEntrada(p), cal, hoje)
    return {
      aqInicio: toIso(p.acqStart), aqFim: toIso(p.acqEnd), direito: c.direito, programados: c.programados, saldo: c.saldo,
      limite: c.limite, tirarAte: c.tirarAte, rotulo: c.rotulo, tom: c.tom,
      parcelas: c.parcelas.map(x => ({ inicio: x.inicio, fim: x.fim, dias: x.dias, aprovada: x.aprovada, retorno: x.retorno })),
    }
  })
  return { hoje, periodos: periodos.filter(p => !(p.saldo === 0 && p.parcelas.every(x => x.fim < hoje))) }
}

// ---------------- ligação com os registros de férias (Vacation) ----------------

const vacEnd = (inicio: string, dias: number) => dateOnly(addDias(inicio, dias - 1))
const diasEntre = (a: Date, b: Date) => diffDias(toIso(b), toIso(a)) + 1

/**
 * Escolhe o período aquisitivo para uma férias nova de `dias` dias começando em `inicio`:
 * o mais antigo que ainda tem saldo suficiente; se nenhum tiver, o mais antigo com algum saldo;
 * por fim, o período em que o início cai.
 */
async function escolherPeriodo(userId: string, inicio: string, dias: number, ignorarParcela?: string) {
  await garantirPeriodos([userId])
  const cal = await calendarioDe(userId)
  const periodos = await carregarPeriodos(userId)
  if (!periodos.length) return null
  const comSaldo = periodos.map(p => {
    const e = paraEntrada(p)
    e.parcelas = e.parcelas.filter(x => x.id !== ignorarParcela)
    return { p, saldo: calcular(e, cal).saldo }
  })
  return (comSaldo.find(x => x.saldo >= dias)
    ?? comSaldo.find(x => x.saldo > 0)
    ?? comSaldo.find(x => toIso(x.p.acqStart) <= inicio && inicio <= toIso(x.p.acqEnd))
    ?? comSaldo[comSaldo.length - 1]).p
}

/** Chamado depois de criar/aprovar/recusar um registro de férias no RH. */
export async function syncFromVacation(vacationId: string, actorId: string | null) {
  const v = await prisma.vacation.findUnique({ where: { id: vacationId }, include: { installment: true, user: { select: { hireDate: true, role: true } } } })
  if (!v) return
  const inst = v.installment
  if (v.status === 'REJECTED') {
    if (!inst) return
    const marcada = inst.accountingNotifiedAt || inst.employeeNotifiedAt || inst.paidAt
    if (marcada) await prisma.vacationInstallment.update({ where: { id: inst.id }, data: { approved: false, vacationId: null } })
    else await prisma.vacationInstallment.delete({ where: { id: inst.id } })
    return
  }
  const inicio = toIso(v.startDate)
  const dias = Math.max(1, diasEntre(v.startDate, v.endDate))
  const approved = v.status === 'APPROVED'
  if (inst) {
    await prisma.vacationInstallment.update({ where: { id: inst.id }, data: { start: dateOnly(inicio), days: dias, approved } })
    return
  }
  if (!v.user.hireDate || v.user.role === 'ACCOUNTANT') return // sem admissão não há período aquisitivo
  const periodo = await escolherPeriodo(v.userId, inicio, dias)
  if (!periodo) return
  await prisma.vacationInstallment.create({
    data: { periodId: periodo.id, start: dateOnly(inicio), days: dias, approved, vacationId: v.id },
  })
  await logActivity({
    actorId, targetUserId: v.userId, category: 'FERIAS', action: 'FERIAS_PARCELA_VINCULADA', entityId: v.id,
    summary: `Férias de ${br(inicio)} (${dias} dias) lançadas no período aquisitivo ${br(toIso(periodo.acqStart))}–${br(toIso(periodo.acqEnd))}`,
  })
}

/** Checagem das regras para um registro de férias ainda não aprovado (usada na tela do RH). */
export async function checarVacation(vacationId: string) {
  const v = await prisma.vacation.findUnique({ where: { id: vacationId }, include: { installment: true, user: { select: { hireDate: true } } } })
  if (!v) return null
  if (!v.user.hireDate) return { semAdmissao: true }
  const inicio = toIso(v.startDate)
  const dias = Math.max(1, diasEntre(v.startDate, v.endDate))
  const periodo = v.installment
    ? await prisma.vacationPeriod.findUnique({ where: { id: v.installment.periodId } })
    : await escolherPeriodo(v.userId, inicio, dias)
  if (!periodo) return null
  const full = await prisma.vacationPeriod.findUnique({ where: { id: periodo.id }, include: periodInclude })
  const entrada = paraEntrada(full!)
  entrada.parcelas = entrada.parcelas.filter(x => x.id !== v.installment?.id)
  entrada.parcelas.push({ inicio, dias, aprovada: true, contabAvisadaEm: null, colabAvisadoEm: null, pagoEm: null })
  const calc = calcular(entrada, await calendarioDe(v.userId))
  return { periodo: { aqInicio: entrada.aqInicio, aqFim: entrada.aqFim }, calc }
}

/**
 * Depois de salvar um período na aba Férias: cria/atualiza/remove os registros de
 * férias (Vacation) para espelhar as parcelas.
 */
export async function syncVacationsFromPeriod(periodId: string, removedVacationIds: string[], tx: Tx = prisma) {
  if (removedVacationIds.length) await tx.vacation.deleteMany({ where: { id: { in: removedVacationIds } } })
  const p = await tx.vacationPeriod.findUnique({ where: { id: periodId }, include: { installments: true } })
  if (!p) return
  for (const x of p.installments) {
    const data = {
      startDate: x.start,
      endDate: vacEnd(toIso(x.start), x.days),
      status: x.approved ? 'APPROVED' as const : 'PENDING' as const,
    }
    if (x.vacationId) {
      await tx.vacation.update({ where: { id: x.vacationId }, data })
    } else {
      const v = await tx.vacation.create({ data: { ...data, userId: p.userId, notes: 'Programada na aba Férias' } })
      await tx.vacationInstallment.update({ where: { id: x.id }, data: { vacationId: v.id } })
    }
  }
}
