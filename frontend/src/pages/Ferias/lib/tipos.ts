export type Papel = 'ADMIN' | 'EDITOR' | 'LEITOR'
export type Tom = 'red' | 'amber' | 'green' | 'gray' | 'blue'

export interface Parcela {
  id?: string
  inicio: string
  dias: number
  aprovada: boolean
  contabAvisadaEm: string | null
  colabAvisadoEm: string | null
  pagoEm: string | null
}
export interface ParcelaCalc extends Parcela {
  fim: string; retorno: string; prazoContabilidade: string; prazoAvisoColaborador: string; prazoPagamento: string
}
export interface Calc {
  direito: number; programados: number; saldo: number; limite: string; tirarAte: string | null; faltamDias: number | null
  prazoPedidoAbono: string; abonoMaximo: number; situacao: string; rotulo: string; tom: Tom
  erros: string[]; avisos: string[]; parcelas: ParcelaCalc[]
}
export interface Periodo {
  id: string; aqInicio: string; aqFim: string; faltas: number; jaTirados: number; abono: number
  abonoPedidoEm: string | null; observacoes: string | null; parcelas: Parcela[]; calc: Calc
}
export interface Colaborador {
  id: string; nome: string; cargo: string | null; gestor: string | null; unidade: string; admissao: string; ativo: boolean
  periodos: Periodo[]; principalId: string | null
}
export interface ItemAgenda {
  data: string; tipo: string; titulo: string; detalhe: string; colaboradorId: string; periodoId: string
  parcelaId?: string; campo?: 'contabAvisadaEm' | 'colabAvisadoEm' | 'pagoEm'; atrasado: boolean
}
export interface Feriado { data: string; nome: string; recorrente: boolean; unidade: string | null; id?: string }
export interface Painel { hoje: string; colaboradores: Colaborador[]; agenda: ItemAgenda[]; feriados: Feriado[] }
