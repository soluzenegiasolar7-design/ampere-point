import { useState } from 'react'
import { ArrowLeft, Pencil, CalendarPlus, AlertCircle, AlertTriangle } from 'lucide-react'
import { api } from '../../services/api'
import { usePainel, useEditor, msgErro } from './store'
import { Botao, Cartao, Chip, Modal, Campo } from './components/ui'
import PeriodoEditor from './components/PeriodoEditor'
import type { Periodo } from './lib/tipos'
import { br, diaSemana } from './lib/datas'

export default function FeriasColaborador() {
  const { dados, recarregar, colaboradorId, ir } = usePainel()
  const editor = useEditor()
  const [periodo, setPeriodo] = useState<Periodo | null>(null)
  const [cargo, setCargo] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  if (!dados) return <p className="text-slate-500">Carregando…</p>
  const c = dados.colaboradores.find(x => x.id === colaboradorId)
  const voltar = <button onClick={() => ir('colaboradores')} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={16} />Colaboradores</button>
  if (!c) return <div className="space-y-3">{voltar}<p className="text-slate-500">Colaborador não encontrado.</p></div>
  const periodos = [...c.periodos].reverse()

  const salvarCargo = async (e: React.FormEvent) => {
    e.preventDefault()
    try { await api.patch(`/api/ferias/colaboradores/${c.id}`, { cargo: cargo || null }); setCargo(null); await recarregar() } catch (err) { setErro(msgErro(err)) }
  }
  // período aquisitivo anterior ao mais antigo (para lançar histórico)
  const novoPeriodoAntigo = async () => {
    const primeiro = c.periodos[0]
    const fim = primeiro ? new Date(Date.UTC(+primeiro.aqInicio.slice(0, 4), +primeiro.aqInicio.slice(5, 7) - 1, +primeiro.aqInicio.slice(8) - 1)).toISOString().slice(0, 10) : c.admissao
    const ini = `${+fim.slice(0, 4) - 1}${fim.slice(4)}`
    const inicio = new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7) - 1, +ini.slice(8) + 1)).toISOString().slice(0, 10)
    try { await api.post(`/api/ferias/colaboradores/${c.id}/periodos`, { aqInicio: inicio, aqFim: fim, parcelas: [] }); await recarregar() } catch (err) { setErro(msgErro(err)) }
  }

  return (
    <div className="space-y-5">
      {voltar}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{c.nome}</h1>
          <p className="mt-1 text-sm text-slate-500">{[c.cargo, c.unidade, `admissão ${br(c.admissao)}`].filter(Boolean).join(' · ')}{!c.ativo && ' · desligado'}</p>
        </div>
        {editor && <Botao onClick={() => setCargo(c.cargo ?? '')}><Pencil size={16} />Editar cargo</Botao>}
      </div>
      {erro && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</p>}

      <div className="grid gap-4">
        {periodos.map(p => (
          <Cartao key={p.id}
            titulo={<span className="flex flex-wrap items-center gap-2">Aquisitivo {br(p.aqInicio)} a {br(p.aqFim)} <Chip tom={p.calc.tom}>{p.calc.rotulo}</Chip></span>}
            acao={<Botao variante={editor ? 'pri' : 'sec'} onClick={() => setPeriodo(p)}><CalendarPlus size={16} />{editor ? 'Programar / editar' : 'Ver detalhes'}</Botao>}>
            <div className="grid gap-4 p-5 md:grid-cols-[1fr_1.4fr]">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">Direito</dt><dd className="font-medium">{p.calc.direito} dias{p.faltas > 5 && <span className="text-amber-700"> ({p.faltas} faltas)</span>}</dd>
                <dt className="text-slate-500">Já tirados</dt><dd className="font-medium">{p.jaTirados}</dd>
                <dt className="text-slate-500">Programados</dt><dd className="font-medium">{p.calc.programados}</dd>
                <dt className="text-slate-500">Abono</dt><dd className="font-medium">{p.abono}{p.abonoPedidoEm && ` · pedido ${br(p.abonoPedidoEm)}`}</dd>
                <dt className="text-slate-500">Saldo sem data</dt><dd className="font-semibold">{p.calc.saldo}</dd>
                <dt className="text-slate-500">Terminar até</dt><dd className="font-medium">{br(p.calc.limite)}</dd>
                {p.calc.tirarAte && <><dt className="text-slate-500">Iniciar saldo até</dt><dd className="font-medium">{br(p.calc.tirarAte)}</dd></>}
              </dl>
              <div className="space-y-2">
                {p.calc.parcelas.map(x => (
                  <div key={x.inicio} className="rounded-xl bg-slate-50 p-3 text-sm">
                    <div className="font-medium text-slate-900">{x.dias} dias · {diaSemana(x.inicio)} {br(x.inicio)} a {br(x.fim)} {!x.aprovada && <Chip tom="blue">a aprovar</Chip>}</div>
                    <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-slate-600">
                      <span>{x.contabAvisadaEm ? `✓ Contabilidade ${br(x.contabAvisadaEm)}` : `Contabilidade até ${br(x.prazoContabilidade)}`}</span>
                      <span>{x.colabAvisadoEm ? `✓ Aviso ${br(x.colabAvisadoEm)}` : `Aviso até ${br(x.prazoAvisoColaborador)}`}</span>
                      <span>{x.pagoEm ? `✓ Pago ${br(x.pagoEm)}` : `Pagar até ${br(x.prazoPagamento)}`}</span>
                    </div>
                  </div>
                ))}
                {p.calc.parcelas.length === 0 && <p className="text-sm text-slate-500">Nenhuma data marcada.</p>}
                {p.calc.erros.map(m => <p key={m} className="flex gap-2 text-sm text-red-700"><AlertCircle size={15} className="mt-0.5 shrink-0" />{m}</p>)}
                {p.calc.avisos.map(m => <p key={m} className="flex gap-2 text-sm text-amber-800"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{m}</p>)}
                {p.observacoes && <p className="text-sm text-slate-600">Obs.: {p.observacoes}</p>}
              </div>
            </div>
          </Cartao>
        ))}
      </div>
      {editor && <button onClick={novoPeriodoAntigo} className="text-sm text-slate-500 underline hover:text-slate-800">Adicionar período aquisitivo anterior (histórico)</button>}

      <Modal aberto={cargo !== null} titulo="Cargo" onFechar={() => setCargo(null)} largura="max-w-md">
        <form onSubmit={salvarCargo} className="space-y-4">
          <Campo label="Cargo" value={cargo ?? ''} onChange={e => setCargo(e.target.value)} placeholder="Ex.: Ajudante de eletricista" />
          <div className="flex justify-end gap-2"><Botao type="button" variante="leve" onClick={() => setCargo(null)}>Cancelar</Botao><Botao variante="pri">Salvar</Botao></div>
        </form>
      </Modal>
      <Modal aberto={!!periodo} titulo={periodo ? `Férias · aquisitivo ${br(periodo.aqInicio)} a ${br(periodo.aqFim)}` : ''} onFechar={() => setPeriodo(null)}>
        {periodo && <PeriodoEditor periodo={periodo} unidade={c.unidade} somenteLeitura={!editor} onCancelar={() => setPeriodo(null)} onSalvo={async () => { setPeriodo(null); await recarregar() }} />}
      </Modal>
    </div>
  )
}
