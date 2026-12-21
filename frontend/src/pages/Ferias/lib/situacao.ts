import type { Colaborador, Periodo } from './tipos'

export const principal = (c: Colaborador): Periodo | undefined => c.periodos.find(p => p.id === c.principalId)

export const FILTROS: { id: string; rotulo: string; tom: string; teste: (c: Colaborador) => boolean }[] = [
  { id: 'atrasadas', rotulo: 'Vencidas ou urgentes', tom: 'text-red-600', teste: c => c.periodos.some(p => ['VENCIDA', 'URGENTE', 'FORA_DO_PRAZO', 'REVISAR'].includes(p.calc.situacao)) },
  { id: 'atencao', rotulo: 'Atenção (até 180 dias)', tom: 'text-amber-600', teste: c => c.periodos.some(p => p.calc.situacao === 'ATENCAO') },
  { id: 'regras', rotulo: 'Com problema nas regras', tom: 'text-red-600', teste: c => c.periodos.some(p => p.calc.erros.length > 0) },
  { id: 'faltas', rotulo: 'Direito reduzido por faltas', tom: 'text-amber-600', teste: c => c.periodos.some(p => p.faltas > 5) },
  { id: 'aprovar', rotulo: 'Programadas a aprovar', tom: 'text-sky-600', teste: c => c.periodos.some(p => p.calc.situacao === 'A_APROVAR') },
  { id: 'prazo', rotulo: 'No prazo', tom: 'text-emerald-600', teste: c => principal(c)?.calc.situacao === 'NO_PRAZO' },
]
