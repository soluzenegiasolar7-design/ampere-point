import { useEffect, useState } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { api } from '../../services/api'
import type { Calc } from './lib/tipos'
import { br } from './lib/datas'

type Resp = { semAdmissao?: boolean; periodo?: { aqInicio: string; aqFim: string }; calc?: Calc } | null

// Mostra, antes de aprovar, como as férias ficam nas regras da CLT
export default function VacationRuleCheck({ vacationId }: { vacationId: string }) {
  const [r, setR] = useState<Resp | undefined>(undefined)
  useEffect(() => {
    let vivo = true
    api.get(`/api/ferias/checar/${vacationId}`).then(x => vivo && setR(x.data)).catch(() => vivo && setR(null))
    return () => { vivo = false }
  }, [vacationId])
  if (r === undefined) return <p className="text-xs text-slate-400 mt-1">Conferindo regras da CLT…</p>
  if (!r) return null
  if (r.semAdmissao) return <p className="text-xs text-amber-700 mt-1">Sem data de admissão: cadastre em Funcionários para conferir as regras.</p>
  const c = r.calc!
  return (
    <div className="mt-1.5 space-y-0.5 text-xs">
      <p className="text-slate-500">Período aquisitivo {br(r.periodo!.aqInicio)}–{br(r.periodo!.aqFim)} · saldo depois: <b className="text-slate-700">{c.saldo} dias</b></p>
      {c.erros.map(m => <p key={m} className="flex gap-1.5 text-red-700"><AlertCircle size={13} className="mt-0.5 shrink-0" />{m}</p>)}
      {c.avisos.map(m => <p key={m} className="flex gap-1.5 text-amber-800"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{m}</p>)}
      {!c.erros.length && !c.avisos.length && <p className="flex gap-1.5 text-emerald-700"><CheckCircle2 size={13} className="mt-0.5 shrink-0" />Dentro das regras da CLT</p>}
    </div>
  )
}
