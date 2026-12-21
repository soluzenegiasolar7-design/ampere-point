import { AlertTriangle } from 'lucide-react'
import { usePainel } from './store'
import { Cartao } from './components/ui'
import Agenda from './components/Agenda'
import LinhaDoTempo from './components/LinhaDoTempo'
import { FILTROS } from './lib/situacao'
import { br } from './lib/datas'

export default function PainelPage() {
  const { dados, erro, ir } = usePainel()
  if (erro) return <p className="rounded-xl bg-red-50 p-4 text-red-700">{erro}</p>
  if (!dados) return <p className="text-slate-500">Carregando…</p>
  const ativos = dados.colaboradores.filter(c => c.ativo)
  const atrasados = dados.agenda.filter(a => a.atrasado).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Férias da equipe</h1>
          <p className="mt-1 text-slate-500">{ativos.length} colaboradores · hoje {br(dados.hoje)}</p>
        </div>
        {atrasados > 0 && <div className="flex items-center gap-2 rounded-xl bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 ring-1 ring-red-200"><AlertTriangle size={16} />{atrasados} {atrasados === 1 ? 'prazo atrasado' : 'prazos atrasados'}</div>}
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-3 lg:grid-cols-6">
        {FILTROS.map(f => (
          <button key={f.id} onClick={() => ir('colaboradores', { filtro: f.id })} className="bg-white px-4 py-3.5 text-left hover:bg-orange-50/50">
            <div className={`text-3xl font-semibold ${f.tom}`}>{ativos.filter(f.teste).length}</div>
            <div className="text-sm text-slate-500">{f.rotulo}</div>
          </button>
        ))}
      </div>

      <Cartao titulo="Linha do tempo"><LinhaDoTempo colaboradores={ativos} hoje={dados.hoje} /></Cartao>

      <Cartao titulo="Agenda de prazos" acao={<span className="text-xs text-slate-500">Contabilidade 45 dias antes · aviso 30 · pagamento 2</span>}>
        <Agenda itens={dados.agenda} hoje={dados.hoje} />
      </Cartao>
    </div>
  )
}
