// Regras de férias (CLT). Tudo com datas "somente dia" em texto AAAA-MM-DD
// e contas em UTC, para não escorregar de dia por causa de fuso.

export const PRAZO_CONTABILIDADE = 45 // dias antes do início
export const PRAZO_AVISO_COLABORADOR = 30 // art. 135
export const PRAZO_PAGAMENTO = 2 // art. 145
export const PRAZO_PEDIDO_ABONO = 15 // dias antes do fim do aquisitivo (art. 143, §1º)

const DIA = 86_400_000

export function toDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10)
}
export function addDias(iso: string, n: number): string {
  return toIso(new Date(toDate(iso).getTime() + n * DIA))
}
export function diffDias(a: string, b: string): number {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / DIA)
}
/** Igual ao EDATE do Excel: mesmo dia N meses depois (ou o último dia do mês). */
export function addMeses(iso: string, meses: number): string {
  const d = toDate(iso)
  const alvo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + meses, 1))
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate()
  alvo.setUTCDate(Math.min(d.getUTCDate(), ultimo))
  return toIso(alvo)
}
export function diaSemana(iso: string): number {
  return toDate(iso).getUTCDay()
}
export const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
export function br(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** Hoje no horário de Brasília. */
export function hojeBR(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

// ---------------- feriados ----------------

function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  return toIso(new Date(Date.UTC(ano, mes - 1, dia)))
}

const NACIONAIS: [string, string][] = [
  ['01-01', 'Confraternização Universal'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'],
  ['09-07', 'Independência'], ['10-12', 'Nossa Senhora Aparecida'], ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'], ['11-20', 'Consciência Negra'], ['12-25', 'Natal'],
]

export function feriadosNacionais(ano: number): { data: string; nome: string }[] {
  return [...NACIONAIS.map(([md, nome]) => ({ data: `${ano}-${md}`, nome })), { data: addDias(pascoa(ano), -2), nome: 'Sexta-feira Santa' }]
    .sort((a, b) => a.data.localeCompare(b.data))
}

export interface FeriadoLocal { data: string; nome: string; recorrente: boolean; unidade: string | null }

export class Calendario {
  private cache = new Map<number, Map<string, string>>()
  constructor(private locais: FeriadoLocal[], private unidade: string) {}

  feriado(iso: string): string | undefined {
    const ano = Number(iso.slice(0, 4))
    let m = this.cache.get(ano)
    if (!m) {
      m = new Map()
      for (const [md, nome] of NACIONAIS) m.set(`${ano}-${md}`, nome)
      m.set(addDias(pascoa(ano), -2), 'Sexta-feira Santa')
      for (const f of this.locais) {
        if (f.unidade && f.unidade !== this.unidade) continue
        const data = f.recorrente ? `${ano}-${f.data.slice(5)}` : f.data
        if (data.startsWith(String(ano))) m.set(data, f.nome)
      }
      this.cache.set(ano, m)
    }
    return m.get(iso)
  }

  /** Art. 134, §3º: início não pode cair nos 2 dias que antecedem feriado ou o descanso semanal (domingo). */
  bloqueioInicio(inicio: string): string | null {
    for (const k of [1, 2]) {
      const d = addDias(inicio, k)
      const quando = k === 1 ? 'na véspera' : 'dois dias antes'
      if (diaSemana(d) === 0) return `${quando} do descanso semanal (domingo, ${br(d)})`
      const f = this.feriado(d)
      if (f) return `${quando} do feriado ${f} (${br(d)})`
    }
    return null
  }
}

// ---------------- cálculo ----------------

export interface ParcelaIn {
  id?: string
  inicio: string
  dias: number
  aprovada: boolean
  contabAvisadaEm: string | null
  colabAvisadoEm: string | null
  pagoEm: string | null
}
export interface PeriodoIn {
  aqInicio: string
  aqFim: string
  faltas: number
  jaTirados: number
  abono: number
  abonoPedidoEm: string | null
  parcelas: ParcelaIn[]
}

export type Situacao =
  | 'SEM_DIREITO' | 'REVISAR' | 'FORA_DO_PRAZO' | 'CONCLUIDA' | 'PROGRAMADA' | 'A_APROVAR'
  | 'EM_AQUISICAO' | 'VENCIDA' | 'URGENTE' | 'ATENCAO' | 'NO_PRAZO'

export const SITUACAO: Record<Situacao, { rotulo: string; tom: 'red' | 'amber' | 'green' | 'gray' | 'blue' }> = {
  SEM_DIREITO: { rotulo: 'Sem direito', tom: 'gray' },
  REVISAR: { rotulo: 'Revisar dias', tom: 'red' },
  FORA_DO_PRAZO: { rotulo: 'Fora do prazo', tom: 'red' },
  VENCIDA: { rotulo: 'Vencida', tom: 'red' },
  URGENTE: { rotulo: 'Urgente', tom: 'red' },
  ATENCAO: { rotulo: 'Atenção', tom: 'amber' },
  NO_PRAZO: { rotulo: 'No prazo', tom: 'green' },
  A_APROVAR: { rotulo: 'Programada (a aprovar)', tom: 'blue' },
  PROGRAMADA: { rotulo: 'Programada', tom: 'green' },
  EM_AQUISICAO: { rotulo: 'Em aquisição', tom: 'gray' },
  CONCLUIDA: { rotulo: 'Concluída', tom: 'gray' },
}

/** Art. 130: dias de direito conforme as faltas injustificadas. */
export function direitoPorFaltas(faltas: number): number {
  if (faltas <= 5) return 30
  if (faltas <= 14) return 24
  if (faltas <= 23) return 18
  if (faltas <= 32) return 12
  return 0
}

export interface ParcelaCalc extends ParcelaIn {
  fim: string
  retorno: string
  prazoContabilidade: string
  prazoAvisoColaborador: string
  prazoPagamento: string
}

export interface Resultado {
  direito: number
  programados: number
  saldo: number
  limite: string // último dia para terminar o descanso
  tirarAte: string | null // último dia para começar o saldo sem data
  faltamDias: number | null
  prazoPedidoAbono: string
  abonoMaximo: number
  situacao: Situacao
  rotulo: string
  tom: string
  erros: string[]
  avisos: string[]
  parcelas: ParcelaCalc[]
}

export function calcular(p: PeriodoIn, cal: Calendario, hoje = hojeBR()): Resultado {
  const erros: string[] = []
  const avisos: string[] = []
  const faltas = Math.max(0, p.faltas || 0)
  const direito = direitoPorFaltas(faltas)
  const ab = Math.max(0, p.abono || 0)
  const tir = Math.max(0, p.jaTirados || 0)

  const parcelas: ParcelaCalc[] = p.parcelas
    .filter(x => x.inicio && x.dias > 0)
    .map(x => ({
      ...x,
      fim: addDias(x.inicio, x.dias - 1),
      retorno: addDias(x.inicio, x.dias),
      prazoContabilidade: addDias(x.inicio, -PRAZO_CONTABILIDADE),
      prazoAvisoColaborador: addDias(x.inicio, -PRAZO_AVISO_COLABORADOR),
      prazoPagamento: addDias(x.inicio, -PRAZO_PAGAMENTO),
    }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio))

  const programados = parcelas.reduce((s, x) => s + x.dias, 0)
  const saldo = direito - tir - programados - ab
  const limite = addMeses(p.aqFim, 12)
  const tirarAte = saldo > 0 ? addDias(limite, -saldo + 1) : null
  const faltamDias = tirarAte ? diffDias(tirarAte, hoje) : null
  const prazoPedidoAbono = addDias(p.aqFim, -PRAZO_PEDIDO_ABONO)
  const abonoMaximo = Math.floor(direito / 3)

  // Faltas
  if (faltas > 5) {
    avisos.push(direito
      ? `${faltas} faltas injustificadas: direito reduzido para ${direito} dias (art. 130)`
      : `${faltas} faltas injustificadas: perde o direito às férias deste período (art. 130)`)
  }
  if (saldo < 0) erros.push(`Os dias lançados passam do direito (${direito}) em ${-saldo}`)

  // Abono
  if (ab > abonoMaximo) erros.push(`Abono de ${ab} dias passa de 1/3 do direito (máximo ${abonoMaximo})`)
  if (ab > 0) {
    if (p.abonoPedidoEm && p.abonoPedidoEm > prazoPedidoAbono) {
      erros.push(`Abono pedido em ${br(p.abonoPedidoEm)}, depois do prazo (${br(prazoPedidoAbono)})`)
    } else if (!p.abonoPedidoEm && hoje > prazoPedidoAbono) {
      avisos.push(`Abono sem data de pedido: o prazo era ${br(prazoPedidoAbono)}`)
    }
  }

  // Divisão
  const nPartes = parcelas.length + (tir > 0 ? 1 : 0)
  if (nPartes > 3) erros.push(`Férias em ${nPartes} partes (contando dias já tirados): o máximo é 3`)
  const temGrande = parcelas.some(x => x.dias >= 14) || tir >= 14
  if (parcelas.length && !temGrande && saldo < 14 && direito >= 14) {
    erros.push('Nenhuma parte tem 14 dias ou mais (exigido quando as férias são divididas)')
  }

  parcelas.forEach((x, i) => {
    const tag = parcelas.length > 1 ? `Parte ${i + 1}: ` : ''
    if (x.dias < 5) erros.push(`${tag}${x.dias} dias; cada parte precisa de no mínimo 5`)
    const b = cal.bloqueioInicio(x.inicio)
    if (b) erros.push(`${tag}início ${DIAS_SEMANA[diaSemana(x.inicio)]} ${br(x.inicio)} cai ${b} (art. 134, §3º)`)
    if (x.fim > limite) erros.push(`${tag}termina ${br(x.fim)}, depois do limite ${br(limite)}: férias em dobro (art. 137)`)
    if (x.inicio <= p.aqFim) avisos.push(`${tag}começa antes de fechar o período aquisitivo (férias antecipadas)`)
    if (i > 0 && x.inicio <= parcelas[i - 1].fim) erros.push(`${tag}se sobrepõe à parte anterior`)
    if (x.inicio >= hoje) {
      if (!x.contabAvisadaEm && hoje > x.prazoContabilidade) avisos.push(`${tag}contabilidade devia ter sido avisada até ${br(x.prazoContabilidade)}`)
      if (!x.colabAvisadoEm && hoje > x.prazoAvisoColaborador) erros.push(`${tag}aviso por escrito ao colaborador atrasado (prazo ${br(x.prazoAvisoColaborador)})`)
      if (!x.pagoEm && hoje > x.prazoPagamento) erros.push(`${tag}pagamento atrasado (prazo ${br(x.prazoPagamento)})`)
    }
    if (x.colabAvisadoEm && x.colabAvisadoEm > x.prazoAvisoColaborador) avisos.push(`${tag}colaborador avisado em ${br(x.colabAvisadoEm)}, com menos de 30 dias`)
    if (x.pagoEm && x.pagoEm > x.prazoPagamento) avisos.push(`${tag}pago em ${br(x.pagoEm)}, depois do prazo (${br(x.prazoPagamento)})`)
  })
  if (nPartes > 1 && !erros.length) avisos.push('Férias divididas: guardar a concordância do colaborador por escrito')

  let situacao: Situacao
  if (!direito) situacao = 'SEM_DIREITO'
  else if (saldo < 0) situacao = 'REVISAR'
  else if (parcelas.some(x => x.fim > limite)) situacao = 'FORA_DO_PRAZO'
  else if (saldo === 0) {
    const ultima = parcelas[parcelas.length - 1]
    if (!ultima || ultima.fim < hoje) situacao = 'CONCLUIDA'
    else situacao = parcelas.some(x => !x.aprovada) ? 'A_APROVAR' : 'PROGRAMADA'
  } else if (hoje <= p.aqFim) situacao = 'EM_AQUISICAO'
  else if (tirarAte && hoje > tirarAte) situacao = 'VENCIDA'
  else if (faltamDias! <= 60) situacao = 'URGENTE'
  else if (faltamDias! <= 180) situacao = 'ATENCAO'
  else situacao = 'NO_PRAZO'

  return {
    direito, programados, saldo, limite, tirarAte, faltamDias, prazoPedidoAbono, abonoMaximo,
    situacao, rotulo: SITUACAO[situacao].rotulo, tom: SITUACAO[situacao].tom, erros, avisos, parcelas,
  }
}

/** Próximo período aquisitivo a partir do anterior (ou da admissão). */
export function proximoAquisitivo(inicio: string): { aqInicio: string; aqFim: string } {
  return { aqInicio: inicio, aqFim: addDias(addMeses(inicio, 12), -1) }
}
