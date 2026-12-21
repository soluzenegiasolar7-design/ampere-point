import { Cartao } from './components/ui'

const PRAZOS = [
  { d: 45, t: 'Aviso à contabilidade', x: 'Alerta 45 dias antes do início, para sobrar tempo de emitir o aviso.' },
  { d: 30, t: 'Aviso ao colaborador', x: 'Por escrito, com pelo menos 30 dias de antecedência (art. 135).' },
  { d: 2, t: 'Pagamento', x: 'Férias + 1/3, incluindo o abono, até dois dias antes do início (art. 145).' },
]
const REGRAS = [
  { t: 'Venda de dias (abono)', x: 'Até um terço das férias. O pedido deve ser feito até 15 dias antes do fim do período aquisitivo (art. 143).' },
  { t: 'Início', x: 'Não pode cair nos dois dias antes de um feriado ou do descanso semanal (art. 134, §3º). Com descanso no domingo, sexta e sábado nunca servem.' },
  { t: 'Divisão', x: 'Até três períodos, com concordância do colaborador: um de pelo menos 14 dias e os demais de no mínimo 5 (art. 134, §1º).' },
  { t: 'Data limite', x: 'Todo o descanso deve terminar dentro dos 12 meses seguintes ao período aquisitivo, ou a empresa paga em dobro (art. 137).' },
  { t: 'Faltas', x: 'Mais de 5 faltas injustificadas no período aquisitivo reduzem os dias de direito (art. 130). O sistema sinaliza sempre que isso acontece.' },
]
const FALTAS = [['até 5', 30], ['6 a 14', 24], ['15 a 23', 18], ['24 a 32', 12], ['mais de 32', 0]] as const

export default function Regras() {
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-bold text-slate-900">Regras conferidas pelo sistema</h1>
      <Cartao titulo="Prazos antes do início das férias">
        <div className="relative px-5 pb-6 pt-10">
          <div className="h-1.5 rounded-full bg-slate-200" />
          {PRAZOS.map(p => (
            <div key={p.d} className="absolute top-5 -translate-x-1/2 text-center" style={{ left: `${5 + ((45 - p.d) / 45) * 85}%` }}>
              <div className="mx-auto size-4 rounded-full border-4 border-white bg-orange-600 shadow" style={{ marginTop: 22 }} />
              <div className="mt-1 text-sm font-semibold">{p.d} dias</div>
            </div>
          ))}
          <div className="absolute top-5 text-center" style={{ left: '93%' }}>
            <div className="mx-auto size-4 rounded-full border-4 border-white bg-slate-900 shadow" style={{ marginTop: 22 }} />
            <div className="mt-1 -translate-x-1/3 text-sm font-semibold">Início</div>
          </div>
          <div className="h-12" />
        </div>
        <div className="grid gap-4 border-t border-slate-100 p-5 sm:grid-cols-3">
          {PRAZOS.map(p => <div key={p.d}><b className="text-slate-900">{p.t}</b><p className="text-sm text-slate-600">{p.x}</p></div>)}
        </div>
      </Cartao>
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Cartao titulo="Regras das datas">
          <div className="grid gap-4 p-5">{REGRAS.map(r => <div key={r.t}><b className="text-slate-900">{r.t}</b><p className="text-sm text-slate-600">{r.x}</p></div>)}</div>
        </Cartao>
        <Cartao titulo="Faltas injustificadas × dias de direito">
          <div className="space-y-2 p-5">
            {FALTAS.map(([f, d]) => (
              <div key={f} className="flex items-center gap-3 text-sm">
                <span className="w-24 text-slate-600">{f}</span>
                <div className="h-6 flex-1 rounded bg-slate-100"><div className="flex h-6 items-center rounded bg-orange-500 px-2 text-xs font-semibold text-white" style={{ width: `${Math.max(d / 30 * 100, 12)}%` }}>{d} dias</div></div>
              </div>
            ))}
          </div>
        </Cartao>
      </div>
    </div>
  )
}
