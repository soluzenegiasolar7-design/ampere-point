import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { Calc, Parcela, Periodo } from '../lib/tipos'
import { addDias, br, diaSemana, hojeBR } from '../lib/datas'
import { api } from '../../../services/api'
import { msgErro } from '../store'
import { Botao, Campo, Check } from './ui'

type Form = Omit<Periodo, 'id' | 'calc'>
const vazia = (): Parcela => ({ inicio: '', dias: 0, aprovada: false, contabAvisadaEm: null, colabAvisadoEm: null, pagoEm: null })

function DataFeito({ label, prazo, valor, onChange }: { label: string; prazo: string | null; valor: string | null; onChange: (v: string | null) => void }) {
  const atrasado = !valor && prazo && hojeBR() > prazo
  return (
    <div className="rounded-xl bg-slate-50 p-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700">{label}</span>
        <span className={atrasado ? 'font-medium text-red-600' : 'text-slate-500'}>{prazo ? `até ${br(prazo)}` : ''}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <input type="date" value={valor ?? ''} onChange={e => onChange(e.target.value || null)} className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2" aria-label={`${label}: feito em`} />
        {!valor && <button type="button" onClick={() => onChange(hojeBR())} className="min-h-10 rounded-lg px-2.5 text-xs font-medium text-orange-700 hover:bg-orange-50">Hoje</button>}
      </div>
    </div>
  )
}

export default function PeriodoEditor({ periodo, unidade, onSalvo, onCancelar, somenteLeitura }: {
  periodo: Periodo; unidade: string; onSalvo: () => void; onCancelar: () => void; somenteLeitura?: boolean
}) {
  const [f, setF] = useState<Form>(() => ({
    aqInicio: periodo.aqInicio, aqFim: periodo.aqFim, faltas: periodo.faltas, jaTirados: periodo.jaTirados, abono: periodo.abono,
    abonoPedidoEm: periodo.abonoPedidoEm, observacoes: periodo.observacoes ?? '', parcelas: periodo.parcelas.map(p => ({ ...p })),
  }))
  const [calc, setCalc] = useState<Calc>(periodo.calc)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const t = useRef<number>(0)

  const corpo = () => ({ ...f, parcelas: f.parcelas.filter(p => p.inicio && p.dias > 0) })
  useEffect(() => {
    clearTimeout(t.current)
    t.current = window.setTimeout(async () => {
      try { const { data } = await api.post('/api/ferias/periodos/simular', { periodo: corpo(), unidade }); setCalc(data) } catch { /* mantém o último cálculo */ }
    }, 300)
    return () => clearTimeout(t.current)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, unidade])

  const setP = (i: number, v: Partial<Parcela>) => setF({ ...f, parcelas: f.parcelas.map((p, k) => (k === i ? { ...p, ...v } : p)) })
  const num = (s: string) => Math.max(0, parseInt(s || '0', 10) || 0)

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault(); setSalvando(true); setErro('')
    try { await api.put(`/api/ferias/periodos/${periodo.id}`, corpo()); onSalvo() }
    catch (err) { setErro(msgErro(err)) } finally { setSalvando(false) }
  }

  return (
    <form onSubmit={salvar} className="space-y-5">
      <fieldset disabled={somenteLeitura} className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Campo label="Aquisitivo de" type="date" value={f.aqInicio} onChange={e => setF({ ...f, aqInicio: e.target.value })} required />
          <Campo label="Aquisitivo até" type="date" value={f.aqFim} onChange={e => setF({ ...f, aqFim: e.target.value })} required />
          <Campo label="Faltas injustificadas" type="number" min={0} inputMode="numeric" value={String(f.faltas)} onChange={e => setF({ ...f, faltas: num(e.target.value) })}
            dica={f.faltas > 5 ? <span className="text-amber-700">Mais de 5: direito cai para {calc.direito} dias</span> : 'Mais de 5 reduz o direito'} />
          <Campo label="Dias já tirados" type="number" min={0} inputMode="numeric" value={String(f.jaTirados)} onChange={e => setF({ ...f, jaTirados: num(e.target.value) })} dica="Antes de usar o sistema" />
          <Campo label="Abono (dias vendidos)" type="number" min={0} max={10} inputMode="numeric" value={String(f.abono)} onChange={e => setF({ ...f, abono: num(e.target.value) })} dica={`Máximo ${calc.abonoMaximo}`} />
          <Campo label="Abono pedido em" type="date" value={f.abonoPedidoEm ?? ''} onChange={e => setF({ ...f, abonoPedidoEm: e.target.value || null })} dica={`Prazo: ${br(calc.prazoPedidoAbono)}`} />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-semibold text-slate-900">Períodos de descanso</h3>
            {f.parcelas.length < 3 && <Botao type="button" variante="leve" onClick={() => setF({ ...f, parcelas: [...f.parcelas, vazia()] })}><Plus size={16} />Adicionar parte</Botao>}
          </div>
          {f.parcelas.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">Nenhuma data marcada. Clique em “Adicionar parte”. Pode dividir em até 3, com concordância do colaborador.</p>}
          <div className="space-y-3">
            {f.parcelas.map((p, i) => {
              const c = calc.parcelas.find(x => x.inicio === p.inicio && x.dias === p.dias)
              const fim = p.inicio && p.dias ? addDias(p.inicio, p.dias - 1) : null
              return (
                <div key={i} className="rounded-2xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <Campo label={`Parte ${i + 1} · início`} type="date" value={p.inicio} onChange={e => setP(i, { inicio: e.target.value })} className="flex-1 basis-40"
                      dica={p.inicio ? `${diaSemana(p.inicio)}${fim ? ` · termina ${br(fim)} · volta ${br(addDias(fim, 1))}` : ''}` : undefined} />
                    <Campo label="Dias" type="number" min={1} max={30} inputMode="numeric" value={p.dias || ''} onChange={e => setP(i, { dias: num(e.target.value) })} className="w-24" />
                    <div className="pb-1"><Check label="Aprovada" checked={p.aprovada} onChange={v => setP(i, { aprovada: v })} /></div>
                    <button type="button" onClick={() => setF({ ...f, parcelas: f.parcelas.filter((_, k) => k !== i) })} className="mb-1 rounded-lg p-2.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remover parte"><Trash2 size={16} /></button>
                  </div>
                  {p.inicio && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <DataFeito label="Contabilidade avisada" prazo={c?.prazoContabilidade ?? addDias(p.inicio, -45)} valor={p.contabAvisadaEm} onChange={v => setP(i, { contabAvisadaEm: v })} />
                      <DataFeito label="Aviso ao colaborador" prazo={c?.prazoAvisoColaborador ?? addDias(p.inicio, -30)} valor={p.colabAvisadoEm} onChange={v => setP(i, { colabAvisadoEm: v })} />
                      <DataFeito label="Pagamento" prazo={c?.prazoPagamento ?? addDias(p.inicio, -2)} valor={p.pagoEm} onChange={v => setP(i, { pagoEm: v })} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <label className="grid gap-1 text-xs font-medium text-slate-500">Observações
          <textarea rows={2} value={f.observacoes ?? ''} onChange={e => setF({ ...f, observacoes: e.target.value })} className="rounded-xl border border-slate-200 p-3 text-base text-slate-900 outline-none focus:border-orange-400" />
        </label>
      </fieldset>

      <div className="rounded-2xl bg-slate-50 p-4 text-sm">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-700">
          <span><b>{calc.rotulo}</b></span>
          <span>Direito <b>{calc.direito}</b></span>
          <span>Programados <b>{calc.programados}</b></span>
          <span>Saldo sem data <b>{calc.saldo}</b></span>
          <span>Terminar tudo até <b>{br(calc.limite)}</b></span>
          {calc.tirarAte && <span>Iniciar saldo até <b>{br(calc.tirarAte)}</b></span>}
        </div>
        <ul className="mt-3 space-y-1.5">
          {calc.erros.map(m => <li key={m} className="flex gap-2 text-red-700"><AlertCircle size={16} className="mt-0.5 shrink-0" />{m}</li>)}
          {calc.avisos.map(m => <li key={m} className="flex gap-2 text-amber-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{m}</li>)}
          {!calc.erros.length && !calc.avisos.length && <li className="flex gap-2 text-emerald-700"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />Tudo certo com as regras.</li>}
        </ul>
      </div>

      {erro && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      <div className="flex justify-end gap-2">
        <Botao type="button" variante="leve" onClick={onCancelar}>{somenteLeitura ? 'Fechar' : 'Cancelar'}</Botao>
        {!somenteLeitura && <Botao variante="pri" disabled={salvando}>{salvando ? 'Salvando…' : calc.erros.length ? 'Salvar mesmo assim' : 'Salvar'}</Botao>}
      </div>
    </form>
  )
}
