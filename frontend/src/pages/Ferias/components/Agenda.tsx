import { useState } from 'react'
import { Check as IcCheck, Undo2 } from 'lucide-react'
import clsx from 'clsx'
import type { ItemAgenda } from '../lib/tipos'
import { brCurto, diffDias, diaSemana } from '../lib/datas'
import { api } from '../../../services/api'
import { usePainel, msgErro } from '../store'

const ROT_CAMPO = { contabAvisadaEm: 'Contabilidade avisada', colabAvisadoEm: 'Aviso entregue', pagoEm: 'Pago' }

export default function Agenda({ itens, hoje, dias = 90 }: { itens: ItemAgenda[]; hoje: string; dias?: number }) {
  const { recarregar, ir } = usePainel()
  const [desfazer, setDesfazer] = useState<{ id: string; campo: string; texto: string } | null>(null)
  const [erro, setErro] = useState('')
  const lista = itens.filter(i => i.atrasado || (i.data >= hoje && diffDias(i.data, hoje) <= dias))

  const marcar = async (i: ItemAgenda) => {
    try {
      await api.patch(`/api/ferias/parcelas/${i.parcelaId}`, { campo: i.campo, data: hoje })
      setDesfazer({ id: i.parcelaId!, campo: i.campo!, texto: `${ROT_CAMPO[i.campo!]}: ${i.detalhe.split(' · ')[0]}` })
      await recarregar()
    } catch (e) { setErro(msgErro(e)) }
  }
  const voltar = async () => {
    if (!desfazer) return
    await api.patch(`/api/ferias/parcelas/${desfazer.id}`, { campo: desfazer.campo, data: null })
    setDesfazer(null); await recarregar()
  }

  const grupos = [
    { t: 'Atrasados', l: lista.filter(i => i.atrasado) },
    { t: 'Próximos 30 dias', l: lista.filter(i => !i.atrasado && diffDias(i.data, hoje) <= 30) },
    { t: `De 31 a ${dias} dias`, l: lista.filter(i => !i.atrasado && diffDias(i.data, hoje) > 30) },
  ].filter(g => g.l.length)

  return (
    <div>
      {erro && <p className="mx-5 mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {desfazer && (
        <div className="mx-5 mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white">
          <span>{desfazer.texto}</span>
          <button onClick={voltar} className="flex items-center gap-1 font-medium text-orange-300"><Undo2 size={15} />Desfazer</button>
        </div>
      )}
      {grupos.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-500">Nenhum prazo nos próximos {dias} dias.</p>}
      {grupos.map(g => (
        <div key={g.t}>
          <h3 className={clsx('px-5 pb-1 pt-4 text-xs font-semibold', g.t === 'Atrasados' ? 'text-red-600' : 'text-slate-500')}>{g.t} · {g.l.length}</h3>
          <ul>
            {g.l.map((i, k) => {
              const dd = diffDias(i.data, hoje)
              return (
                <li key={k} className="flex items-start gap-3 border-t border-slate-100 px-5 py-3 first:border-t-0">
                  <div className={clsx('w-14 shrink-0 text-sm font-semibold tabular-nums', i.atrasado ? 'text-red-600' : 'text-slate-900')}>
                    {brCurto(i.data)}
                    <div className="text-xs font-normal text-slate-500">{i.atrasado ? `há ${-dd}d` : dd === 0 ? 'hoje' : `${diaSemana(i.data)} · ${dd}d`}</div>
                  </div>
                  <button onClick={() => ir('colaborador', { colaboradorId: i.colaboradorId })} className="min-w-0 flex-1 text-left">
                    <div className="text-sm font-medium text-slate-900">{i.titulo}</div>
                    <div className="text-sm text-slate-500 sm:truncate">{i.detalhe}</div>
                  </button>
                  {i.campo && (
                    <button onClick={() => marcar(i)} className="flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50" title="Marcar como feito hoje">
                      <IcCheck size={14} />Feito
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}
