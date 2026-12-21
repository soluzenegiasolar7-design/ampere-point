import { useMemo, useState } from 'react'
import { Search, AlertCircle } from 'lucide-react'
import clsx from 'clsx'
import { usePainel } from './store'
import { Cartao, Chip, Check } from './components/ui'
import { FILTROS, principal } from './lib/situacao'
import { br } from './lib/datas'

export default function Colaboradores() {
  const { dados, inativos, setInativos, filtro, ir } = usePainel()
  const [busca, setBusca] = useState('')

  const lista = useMemo(() => {
    if (!dados) return []
    const q = busca.toLowerCase().trim()
    const f = FILTROS.find(x => x.id === filtro)
    return dados.colaboradores
      .filter(c => (!f || f.teste(c)) && (!q || [c.nome, c.cargo, c.unidade].join(' ').toLowerCase().includes(q)))
      .sort((a, b) => {
        const pa = principal(a), pb = principal(b)
        return (pa?.calc.tirarAte || pa?.calc.limite || '9').localeCompare(pb?.calc.tirarAte || pb?.calc.limite || '9') || a.nome.localeCompare(b.nome)
      })
  }, [dados, busca, filtro])

  if (!dados) return <p className="text-slate-500">Carregando…</p>

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">Colaboradores</h1>
        <p className="text-xs text-slate-500">Cadastro, admissão e desligamento ficam em Funcionários</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 flex-1 basis-64 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
          <Search size={16} className="text-slate-400" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nome, cargo ou unidade" className="w-full bg-transparent outline-none" />
        </label>
        <select value={filtro} onChange={e => ir('colaboradores', { filtro: e.target.value })} className="min-h-11 rounded-xl border border-slate-200 bg-white px-3">
          <option value="">Todos</option>
          {FILTROS.map(f => <option key={f.id} value={f.id}>{f.rotulo}</option>)}
        </select>
        <Check label="Mostrar desligados" checked={inativos} onChange={setInativos} />
      </div>

      <Cartao>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100">
                <th className="px-4 py-3 font-medium">Colaborador</th>
                <th className="px-4 py-3 font-medium">Situação</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Aquisitivo</th>
                <th className="px-4 py-3 font-medium">Saldo</th>
                <th className="px-4 py-3 font-medium">Iniciar até</th>
              </tr>
            </thead>
            <tbody>
              {lista.map(c => {
                const p = principal(c)
                const problemas = c.periodos.flatMap(x => x.calc.erros).length
                const faltas = c.periodos.some(x => x.faltas > 5)
                return (
                  <tr key={c.id} onClick={() => ir('colaborador', { colaboradorId: c.id })} className={clsx('cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50', !c.ativo && 'opacity-60')}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{c.nome}</div>
                      <div className="text-xs text-slate-500">{[c.cargo, c.unidade].filter(Boolean).join(' · ')}{!c.ativo && ' · desligado'}</div>
                      {(problemas > 0 || faltas) && (
                        <div className="mt-1 flex flex-wrap gap-2 text-xs">
                          {problemas > 0 && <span className="flex items-center gap-1 text-red-600"><AlertCircle size={12} />{problemas} {problemas === 1 ? 'problema' : 'problemas'} nas regras</span>}
                          {faltas && <span className="text-amber-700">Direito reduzido por faltas</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">{p ? <Chip tom={p.calc.tom}>{p.calc.rotulo}</Chip> : <Chip tom="gray">Sem pendências</Chip>}</td>
                    <td className="hidden px-4 py-3 tabular-nums text-slate-600 md:table-cell">{p ? `${br(p.aqInicio)} a ${br(p.aqFim)}` : '—'}</td>
                    <td className="px-4 py-3 tabular-nums">{p ? <><b className="font-semibold">{p.calc.saldo}</b> <span className="text-slate-500">de {p.calc.direito}</span></> : '—'}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {p?.calc.tirarAte ? <>{br(p.calc.tirarAte)}{p.calc.faltamDias !== null && p.calc.faltamDias >= 0 && dados.hoje > p.aqFim && <div className="text-xs text-slate-500">faltam {p.calc.faltamDias} dias</div>}</> : '—'}
                    </td>
                  </tr>
                )
              })}
              {lista.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-slate-500">Nenhum colaborador encontrado.</td></tr>}
            </tbody>
          </table>
        </div>
      </Cartao>

    </div>
  )
}
