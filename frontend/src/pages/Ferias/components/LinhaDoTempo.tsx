import { usePainel } from '../store'
import type { Colaborador } from '../lib/tipos'
import { addDias, br, diffDias, MESES, toDate, toIso } from '../lib/datas'

export default function LinhaDoTempo({ colaboradores, hoje }: { colaboradores: Colaborador[]; hoje: string }) {
  const { ir } = usePainel()
  const h = toDate(hoje)
  const ini = toIso(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth(), 1)))
  const fim = toIso(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() + 12, 1)))
  const total = diffDias(fim, ini)
  const x = (d: string) => Math.max(0, Math.min(100, (diffDias(d, ini) / total) * 100))
  const meses = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() + i, 1)); return MESES[d.getUTCMonth()] + (d.getUTCMonth() === 0 || i === 0 ? ` ${String(d.getUTCFullYear()).slice(2)}` : '') })

  const linhas = colaboradores.map(c => {
    const parcelas = c.periodos.flatMap(p => p.calc.parcelas.filter(q => q.fim >= ini && q.inicio < fim))
    const limites = c.periodos.filter(p => p.calc.saldo > 0 && p.calc.limite >= ini && p.calc.limite < fim && hoje > p.aqFim)
    return { c, parcelas, limites }
  }).filter(l => l.parcelas.length || l.limites.length)

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[640px] pb-2">
        <div className="grid grid-cols-[170px_1fr] text-xs text-slate-500">
          <div className="px-4 py-2">Próximos 12 meses</div>
          <div className="grid grid-cols-12">{meses.map(m => <div key={m} className="border-l border-slate-200 px-1.5 py-2">{m}</div>)}</div>
        </div>
        {linhas.length === 0 && <p className="px-4 py-6 text-sm text-slate-500">Nenhuma férias programada nem prazo vencendo nos próximos 12 meses.</p>}
        {linhas.map(({ c, parcelas, limites }) => (
          <button key={c.id} onClick={() => ir('colaborador', { colaboradorId: c.id })} className="grid w-full grid-cols-[170px_1fr] items-center text-left hover:bg-slate-50">
            <div className="truncate px-4 py-1.5 text-sm text-slate-800" title={c.nome}>{c.nome.split(' ').slice(0, 2).join(' ')}</div>
            <div className="relative h-8" style={{ backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 calc(100%/12 - 1px), #e2e8f0 calc(100%/12 - 1px) calc(100%/12))' }}>
              {parcelas.map(p => (
                <div key={p.inicio} title={`${p.dias} dias · ${br(p.inicio)} a ${br(p.fim)}${p.aprovada ? '' : ' (a aprovar)'}`}
                  className={p.aprovada ? 'absolute top-2 h-4 rounded bg-orange-500' : 'absolute top-2 h-4 rounded border-2 border-dashed border-orange-500 bg-orange-50'}
                  style={{ left: `${x(p.inicio)}%`, width: `${Math.max(0.8, x(addDias(p.fim, 1)) - x(p.inicio))}%` }} />
              ))}
              {limites.map(p => (
                <div key={p.id} title={`Limite para terminar: ${br(p.calc.limite)} (${p.calc.saldo} dias sem data)`}
                  className={`absolute top-1 h-6 w-[3px] rounded ${p.calc.tom === 'red' ? 'bg-red-600' : 'bg-slate-800'}`} style={{ left: `${x(p.calc.limite)}%` }} />
              ))}
              <div className="absolute top-0 h-8 w-0.5 bg-orange-600/40" style={{ left: `${x(hoje)}%` }} title="Hoje" />
            </div>
          </button>
        ))}
        <div className="flex flex-wrap gap-x-5 gap-y-1 px-4 pt-3 text-xs text-slate-500">
          <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-5 rounded bg-orange-500" />Aprovada</span>
          <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-5 rounded border-2 border-dashed border-orange-500" />A aprovar</span>
          <span className="flex items-center gap-1.5"><i className="inline-block h-3 w-[3px] bg-slate-800" />Limite para terminar (saldo sem data)</span>
        </div>
      </div>
    </div>
  )
}
