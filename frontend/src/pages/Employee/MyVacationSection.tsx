import { useEffect, useState } from 'react'
import { Palmtree, ChevronDown } from 'lucide-react'
import { api } from '../../services/api'
import { Card } from '../../components/ui/Card'
import { br } from '../Ferias/lib/datas'

interface Periodo {
  aqInicio: string; aqFim: string; direito: number; programados: number; saldo: number
  limite: string; tirarAte: string | null; rotulo: string
  parcelas: { inicio: string; fim: string; dias: number; aprovada: boolean; retorno: string }[]
}

// Funcionário: saldo de férias e férias marcadas
export default function MyVacationSection() {
  const [open, setOpen] = useState(false)
  const [dados, setDados] = useState<{ hoje: string; periodos: Periodo[] } | null>(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    api.get('/api/ferias/meu').then(r => setDados(r.data)).catch(() => setErro(true))
  }, [])

  const saldo = dados?.periodos.reduce((s, p) => s + Math.max(0, p.saldo), 0) ?? 0
  const proxima = dados?.periodos.flatMap(p => p.parcelas).filter(x => x.fim >= dados.hoje).sort((a, b) => a.inicio.localeCompare(b.inicio))[0]

  return (
    <Card>
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between">
        <span className="flex items-center gap-2 font-semibold text-slate-900">
          <Palmtree size={18} className="text-orange-600" /> Minhas férias
        </span>
        <span className="flex items-center gap-2">
          {dados && <span className="text-xs text-slate-500">{saldo} dia{saldo === 1 ? '' : 's'} sem data</span>}
          <ChevronDown size={16} className={`text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div className="mt-4 space-y-3">
          {erro && <p className="text-sm text-slate-500">Não foi possível carregar suas férias agora.</p>}
          {dados && dados.periodos.length === 0 && <p className="text-sm text-slate-500">Nenhum período de férias em aberto.</p>}
          {proxima && (
            <div className="rounded-xl bg-orange-50 border border-orange-200 px-4 py-3">
              <p className="text-xs text-orange-700 font-semibold">Próximas férias{proxima.aprovada ? '' : ' (aguardando aprovação)'}</p>
              <p className="text-sm font-bold text-slate-900">{br(proxima.inicio)} a {br(proxima.fim)} · {proxima.dias} dias</p>
              <p className="text-xs text-slate-600">Volta ao trabalho em {br(proxima.retorno)}</p>
            </div>
          )}
          {dados?.periodos.map(p => (
            <div key={p.aqInicio} className="rounded-xl bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500">Período aquisitivo {br(p.aqInicio)} a {br(p.aqFim)}</p>
              <div className="mt-1 grid grid-cols-3 gap-2 text-center">
                <div><p className="text-xs text-slate-500">Direito</p><p className="font-bold text-slate-900 text-sm">{p.direito}</p></div>
                <div><p className="text-xs text-slate-500">Marcados</p><p className="font-bold text-slate-900 text-sm">{p.programados}</p></div>
                <div><p className="text-xs text-slate-500">Sem data</p><p className="font-bold text-orange-700 text-sm">{p.saldo}</p></div>
              </div>
              {p.saldo > 0 && <p className="mt-2 text-xs text-slate-500">Todo o descanso deste período precisa terminar até {br(p.limite)}.</p>}
            </div>
          ))}
          <p className="text-xs text-slate-400">Para marcar férias, fale com seu gestor.</p>
        </div>
      )}
    </Card>
  )
}
