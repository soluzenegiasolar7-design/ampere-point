import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, PenLine, Download, Camera, X, Check, Clock, Minus } from 'lucide-react'
import { api, photoUrl } from '../../services/api'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'

interface DocRef { id: string; signedAt: string; code: string }
interface Row {
  userId: string; name: string; unit: string | null
  signature: { id: string; createdAt: string; autoChosen: boolean; candidates: number } | null
  espelho: { status: 'ASSINADO' | 'PENDENTE' | 'NAO_SE_APLICA'; doc: DocRef | null }
  holerite: { status: 'ASSINADO' | 'PENDENTE' | 'ATUALIZADO' | 'SEM_HOLERITE'; doc: DocRef | null }
}

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

function prevMonth() {
  const [y, m] = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Recife' }).split('-').map(Number)
  return m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 }
}

export default function SignaturesPanel() {
  const [mode, setMode] = useState<'mes' | 'ano'>('mes')
  const [ym, setYm] = useState(prevMonth())
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [viewSig, setViewSig] = useState<Row | null>(null)
  const [viewSelfie, setViewSelfie] = useState<{ name: string; docId: string } | null>(null)

  useEffect(() => {
    setLoading(true); setError('')
    api.get(`/api/signatures/status?month=${ym.y}-${String(ym.m).padStart(2, '0')}`)
      .then(r => setRows(r.data))
      .catch(e => setError(e?.response?.data?.error || 'Erro ao carregar assinaturas'))
      .finally(() => setLoading(false))
  }, [ym])

  const shift = (d: number) => setYm(({ y, m }) => {
    const t = y * 12 + (m - 1) + d
    return { y: Math.floor(t / 12), m: (t % 12) + 1 }
  })

  const counts = useMemo(() => ({
    semAssinatura: rows.filter(r => !r.signature).length,
    espelho: rows.filter(r => r.espelho.status === 'PENDENTE').length,
    holerite: rows.filter(r => r.holerite.status === 'PENDENTE' || r.holerite.status === 'ATUALIZADO').length,
  }), [rows])

  const cell = (kind: 'espelho' | 'holerite', r: Row) => {
    const s = r[kind]
    if (s.status === 'ASSINADO' && s.doc) {
      return (
        <div className="flex flex-col gap-1">
          <Badge variant="success">Assinado {new Date(s.doc.signedAt).toLocaleDateString('pt-BR')}</Badge>
          <div className="flex gap-2">
            <a href={photoUrl(`/api/signatures/documents/${s.doc.id}/pdf`)} target="_blank" rel="noreferrer"
              className="text-xs text-orange-600 inline-flex items-center gap-1"><Download size={12} /> PDF</a>
            <button onClick={() => setViewSelfie({ name: r.name, docId: s.doc!.id })}
              className="text-xs text-slate-600 inline-flex items-center gap-1"><Camera size={12} /> Selfie</button>
          </div>
        </div>
      )
    }
    if (s.status === 'NAO_SE_APLICA') return <span className="text-xs text-slate-400">—</span>
    if (s.status === 'SEM_HOLERITE') return <span className="text-xs text-slate-400">Holerite não enviado</span>
    if (s.status === 'ATUALIZADO') return <Badge variant="warning">Reenviado — pendente</Badge>
    return <Badge variant="warning">Pendente</Badge>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900 flex items-center gap-2"><PenLine size={16} className="text-orange-600" /> Assinaturas {mode === 'mes' ? 'do mês' : 'do ano'}</h3>
          <p className="text-xs text-slate-500">Espelho de ponto e holerite assinados pelo funcionário, com selfie de confirmação.</p>
        </div>
        <div className="flex items-center gap-2">
        <div className="flex bg-white border border-slate-200 rounded-xl p-1">
          {(['mes', 'ano'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={`px-3 py-1 rounded-lg text-sm font-medium ${mode === m ? 'bg-orange-600 text-white' : 'text-slate-600 hover:text-slate-900'}`}>
              {m === 'mes' ? 'Mês' : 'Ano'}
            </button>
          ))}
        </div>
        {mode === 'mes' && <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-1 py-1">
          <button onClick={() => shift(-1)} className="p-1.5 text-slate-500 hover:text-slate-900"><ChevronLeft size={16} /></button>
          <span className="text-sm font-semibold text-slate-900 w-36 text-center">{MONTHS[ym.m - 1]} {ym.y}</span>
          <button onClick={() => shift(1)} className="p-1.5 text-slate-500 hover:text-slate-900"><ChevronRight size={16} /></button>
        </div>}
        </div>
      </div>

      {mode === 'ano' ? <YearView /> : <>

      {!loading && !error && rows.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {[['Espelhos pendentes', counts.espelho], ['Holerites pendentes', counts.holerite], ['Sem assinatura cadastrada', counts.semAssinatura]].map(([l, n]) => (
            <div key={l as string} className="bg-white border border-slate-200 rounded-xl px-3 py-2">
              <p className={`text-lg font-bold ${n ? 'text-orange-600' : 'text-emerald-600'}`}>{n as number}</p>
              <p className="text-xs text-slate-500">{l as string}</p>
            </div>
          ))}
        </div>
      )}

      {loading ? <div className="flex justify-center py-10"><Spinner className="text-orange-600" /></div>
        : error ? <p className="text-sm text-red-600">{error}</p>
          : rows.length === 0 ? <p className="text-sm text-slate-500">Nenhum funcionário ativo.</p> : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                    <th className="px-4 py-2.5 font-medium">Funcionário</th>
                    <th className="px-4 py-2.5 font-medium">Assinatura</th>
                    <th className="px-4 py-2.5 font-medium">Espelho de ponto</th>
                    <th className="px-4 py-2.5 font-medium">Holerite</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(r => (
                    <tr key={r.userId}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{r.name}</p>
                        {r.unit && <p className="text-xs text-slate-500">{r.unit}</p>}
                      </td>
                      <td className="px-4 py-3">
                        {r.signature ? (
                          <button onClick={() => setViewSig(r)} title="Ver assinatura e foto original">
                            <img src={`${photoUrl(`/api/signatures/user/${r.userId}/signature/image`)}&v=${r.signature.id}`} alt="" className="h-9 max-w-[140px] object-contain" />
                          </button>
                        ) : <Badge variant="danger">Não cadastrada</Badge>}
                      </td>
                      <td className="px-4 py-3">{cell('espelho', r)}</td>
                      <td className="px-4 py-3">{cell('holerite', r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

      <p className="text-xs text-slate-500">Lembrete no WhatsApp: nos dias 5 e 10 de cada mês, com quem ainda não assinou o mês anterior.</p>
      </>}

      {(viewSig || viewSelfie) && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={() => { setViewSig(null); setViewSelfie(null) }}>
          <div className="bg-white rounded-2xl p-4 max-w-lg w-full space-y-3" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-900">{viewSig ? `Assinatura de ${viewSig.name}` : `Selfie de ${viewSelfie!.name}`}</p>
              <button onClick={() => { setViewSig(null); setViewSelfie(null) }} className="p-1 text-slate-500"><X size={18} /></button>
            </div>
            {viewSig && viewSig.signature && (
              <>
                <div className="border border-slate-200 rounded-xl p-3">
                  <img src={`${photoUrl(`/api/signatures/user/${viewSig.userId}/signature/image`)}&v=${viewSig.signature.id}`} alt="" className="max-h-24 mx-auto" />
                </div>
                <p className="text-xs text-slate-500">
                  Cadastrada em {new Date(viewSig.signature.createdAt).toLocaleDateString('pt-BR')} · {viewSig.signature.candidates} assinatura(s) na foto ·
                  {viewSig.signature.autoChosen ? ' escolhida a mais nítida automaticamente' : ' escolhida pelo funcionário'}
                </p>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Foto original do papel</p>
                <img src={`${photoUrl(`/api/signatures/user/${viewSig.userId}/signature/source`)}&v=${viewSig.signature.id}`} alt="" className="rounded-xl max-h-80 mx-auto" />
              </>
            )}
            {viewSelfie && <img src={photoUrl(`/api/signatures/documents/${viewSelfie.docId}/selfie`)} alt="" className="rounded-xl max-h-[70vh] mx-auto" />}
          </div>
        </div>
      )}
    </div>
  )
}

// ───────────── Visão anual ─────────────

interface YearRow {
  userId: string; name: string; unit: string | null; hasSignature: boolean
  months: { month: number; status: string; doc: DocRef | null }[]
}
const SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

function YearView() {
  const [year, setYear] = useState(prevMonth().y)
  const [kind, setKind] = useState<'ESPELHO_PONTO' | 'HOLERITE'>('ESPELHO_PONTO')
  const [person, setPerson] = useState('')
  const [rows, setRows] = useState<YearRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true); setError('')
    api.get(`/api/signatures/year?year=${year}&kind=${kind}`)
      .then(r => setRows(r.data))
      .catch(e => setError(e?.response?.data?.error || 'Erro ao carregar o ano'))
      .finally(() => setLoading(false))
  }, [year, kind])

  const shown = person ? rows.filter(r => r.userId === person) : rows
  const kindLabel = kind === 'ESPELHO_PONTO' ? 'espelhos' : 'holerites'
  const signedIn = (r: YearRow) => r.months.filter(m => m.status === 'ASSINADO').length
  const dueIn = (r: YearRow) => r.months.filter(m => m.status !== 'NAO_SE_APLICA' && m.status !== 'SEM_HOLERITE').length

  const cell = (m: YearRow['months'][number]) => {
    if (m.status === 'ASSINADO' && m.doc) {
      return (
        <a href={photoUrl(`/api/signatures/documents/${m.doc.id}/pdf`)} target="_blank" rel="noreferrer"
          title={`Assinado em ${new Date(m.doc.signedAt).toLocaleDateString('pt-BR')} — abrir PDF`}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 hover:bg-emerald-200">
          <Check size={14} />
        </a>
      )
    }
    if (m.status === 'PENDENTE' || m.status === 'ATUALIZADO') {
      return <span title={m.status === 'ATUALIZADO' ? 'Reenviado — pendente' : 'Pendente'} className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-orange-100 text-orange-700"><Clock size={13} /></span>
    }
    return <span title={m.status === 'SEM_HOLERITE' ? 'Holerite não enviado' : 'Não se aplica'} className="inline-flex h-7 w-7 items-center justify-center text-slate-300"><Minus size={13} /></span>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 bg-white border border-slate-200 rounded-2xl p-3">
        <div>
          <label className="text-xs text-slate-500 block mb-1">Ano</label>
          <div className="flex items-center gap-1 border border-slate-300 rounded-xl px-1 py-1">
            <button onClick={() => setYear(y => y - 1)} className="p-1 text-slate-500 hover:text-slate-900"><ChevronLeft size={16} /></button>
            <span className="text-sm font-semibold text-slate-900 w-12 text-center">{year}</span>
            <button onClick={() => setYear(y => y + 1)} className="p-1 text-slate-500 hover:text-slate-900"><ChevronRight size={16} /></button>
          </div>
        </div>
        <div>
          <label className="text-xs text-slate-500 block mb-1">Documento</label>
          <select value={kind} onChange={e => setKind(e.target.value as any)} className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm">
            <option value="ESPELHO_PONTO">Espelho de ponto</option>
            <option value="HOLERITE">Holerite</option>
          </select>
        </div>
        <div className="min-w-[220px]">
          <label className="text-xs text-slate-500 block mb-1">Funcionário</label>
          <select value={person} onChange={e => setPerson(e.target.value)} className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm w-full">
            <option value="">Todos</option>
            {rows.map(r => <option key={r.userId} value={r.userId}>{r.name}{r.unit ? ` (${r.unit})` : ''}</option>)}
          </select>
        </div>
      </div>

      {loading ? <div className="flex justify-center py-10"><Spinner className="text-orange-600" /></div>
        : error ? <p className="text-sm text-red-600">{error}</p>
          : shown.length === 0 ? <p className="text-sm text-slate-500">Nenhum funcionário ativo.</p> : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 border-b border-slate-100">
                    <th className="px-4 py-2.5 font-medium text-left">Funcionário</th>
                    {SHORT.map(m => <th key={m} className="px-1 py-2.5 font-medium text-center">{m}</th>)}
                    <th className="px-4 py-2.5 font-medium text-left">Ano</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map(r => (
                    <tr key={r.userId}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{r.name}</p>
                        <p className="text-xs text-slate-500">{r.unit}{!r.hasSignature && <span className="text-red-600"> · sem assinatura</span>}</p>
                      </td>
                      {r.months.map(m => <td key={m.month} className="px-1 py-2.5 text-center">{cell(m)}</td>)}
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <p className="text-xs text-slate-600 mb-1">{signedIn(r)} de {dueIn(r)} assinados</p>
                        {dueIn(r) > 0 && (
                          <a href={photoUrl(`/api/signatures/user/${r.userId}/year/${year}/${kind}/pdf`)} target="_blank" rel="noreferrer"
                            className="text-xs font-medium text-orange-600 inline-flex items-center gap-1"><Download size={12} /> Baixar ano</a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

      <div className="flex flex-wrap gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1"><span className="inline-flex h-5 w-5 items-center justify-center rounded bg-emerald-100 text-emerald-700"><Check size={11} /></span> Assinado (clique para abrir)</span>
        <span className="inline-flex items-center gap-1"><span className="inline-flex h-5 w-5 items-center justify-center rounded bg-orange-100 text-orange-700"><Clock size={11} /></span> Pendente</span>
        <span className="inline-flex items-center gap-1"><Minus size={11} className="text-slate-300" /> {kind === 'HOLERITE' ? 'Holerite não enviado / ' : ''}fora do período</span>
        <span>"Baixar ano" junta os {kindLabel} do ano num PDF só: assinados na versão assinada, pendentes ainda sem assinatura.</span>
      </div>
    </div>
  )
}
