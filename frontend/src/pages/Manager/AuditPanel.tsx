import { useEffect, useMemo, useState } from 'react'
import {
  ShieldCheck, Plus, ArrowLeft, RefreshCw, Trash2, Download, CheckCircle2, XCircle, Undo2,
  AlertTriangle, AlertOctagon, Info, CalendarDays, Clock, ChevronRight,
} from 'lucide-react'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { api } from '../../services/api'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'

interface Employee { id: string; name: string; unit?: string }

type Severity = 'INFO' | 'WARNING' | 'CRITICAL'
type FindingStatus = 'PENDING' | 'JUSTIFIED' | 'IRREGULAR'

interface Finding {
  id: string; date: string; type: string; severity: Severity; description: string
  status: FindingStatus; note: string | null; reviewedBy: string | null; reviewedAt: string | null
}

type PunchType = 'ENTRADA' | 'SAIDA_ALMOCO' | 'RETORNO_ALMOCO' | 'SAIDA'
interface SheetPunch { time: string; adjusted: boolean }
interface SheetRow {
  date: string; weekday: number
  kind: 'normal' | 'feriado' | 'facultativo' | 'fim_de_semana' | 'afastamento' | 'sem_ponto' | 'hoje'
  punches: Partial<Record<PunchType, SheetPunch>>
  extraPunches: (SheetPunch & { type: PunchType })[]
  workedMinutes: number | null
  notes: string[]
}

interface AuditDetail {
  id: string; status: 'OPEN' | 'CLOSED'; periodStart: string; periodEnd: string
  openedBy: string; closedBy: string | null; closedAt: string | null; conclusion: string | null
  analyzedAt: string; createdAt: string
  user: { id: string; name: string; unit: string | null; contractHours: number }
  findings: Finding[]
  stats: { daysWithPunch: number; workedMinutes: number }
  sheet: SheetRow[]
  names: Record<string, string>
}

interface AuditSummary {
  id: string; status: 'OPEN' | 'CLOSED'; periodStart: string; periodEnd: string; createdAt: string; closedAt: string | null
  user: { id: string; name: string; unit: string | null }
  counts: { total: number; pending: number; irregular: number; justified: number; critical: number }
}

const TYPE_LABEL: Record<string, string> = {
  DIA_SEM_PONTO: 'Dia sem ponto',
  BATIDAS_INCOMPLETAS: 'Batidas incompletas',
  ORDEM_INVALIDA: 'Batidas fora de ordem',
  SEM_SELFIE: 'Sem selfie',
  SEM_GPS: 'Sem GPS',
  GPS_IMPRECISO: 'GPS impreciso',
  PONTO_MANUAL: 'Ponto manual',
  AJUSTE_APROVADO: 'Ajuste aprovado',
  ALMOCO_CURTO: 'Almoço curto',
  ALMOCO_LONGO: 'Almoço longo',
  INTERJORNADA: 'Descanso < 11h',
  HORA_EXTRA_EXCESSIVA: 'Hora extra > 2h',
  TRABALHO_FERIADO: 'Trabalho em feriado',
  FACULTATIVO_SEM_PONTO: 'Facultativo sem ponto',
}

const SEVERITY: Record<Severity, { label: string; variant: 'danger' | 'warning' | 'info'; icon: React.ReactNode }> = {
  CRITICAL: { label: 'Crítico', variant: 'danger', icon: <AlertOctagon size={12} /> },
  WARNING: { label: 'Atenção', variant: 'warning', icon: <AlertTriangle size={12} /> },
  INFO: { label: 'Informativo', variant: 'info', icon: <Info size={12} /> },
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const PUNCH_LABEL: Record<PunchType, string> = { ENTRADA: 'Entrada', SAIDA_ALMOCO: 'Saída almoço', RETORNO_ALMOCO: 'Retorno', SAIDA: 'Saída' }
const PUNCH_ORDER: PunchType[] = ['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']

// Datas "somente dia" chegam como meia-noite UTC: formatar em UTC evita mostrar o dia anterior
function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
}
function fmtDayWithWeekday(d: string) {
  return `${WEEKDAYS[new Date(d).getUTCDay()]}, ${fmtDate(d)}`
}
function fmtDateTime(d: string) {
  return new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
function fmtMinutes(min: number) {
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`
}
function localDateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
// A fonte padrão do jsPDF só cobre Latin-1 (+ travessões e aspas): setas, emojis etc. embaralham a linha
function pdfText(t: string) {
  return t.replace(/→/g, '>').replace(/[^\u0000-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u2022]/g, '')
}

function errMsg(e: any, fallback: string) {
  return e?.response?.data?.error || fallback
}

function statusBadge(s: FindingStatus) {
  if (s === 'JUSTIFIED') return <Badge variant="success">Justificado</Badge>
  if (s === 'IRREGULAR') return <Badge variant="danger">Irregular</Badge>
  return <Badge>Pendente</Badge>
}

const inputCls = 'bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 w-full'
const labelCls = 'text-xs text-slate-500 block mb-1'

export default function AuditPanel({ employees }: { employees: Employee[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)

  if (selectedId) return <AuditDetailView id={selectedId} onBack={() => setSelectedId(null)} />
  return <AuditList employees={employees} onOpen={setSelectedId} />
}

// ─────────────────────────────── Lista + abertura ───────────────────────────────

function AuditList({ employees, onOpen }: { employees: Employee[]; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<'OPEN' | 'CLOSED' | ''>('OPEN')
  const [audits, setAudits] = useState<AuditSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [showForm, setShowForm] = useState(false)
  const [userId, setUserId] = useState('')
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(1); return localDateKey(d) })
  const [to, setTo] = useState(() => localDateKey(new Date()))
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api.get(`/api/punch-audits${filter ? `?status=${filter}` : ''}`)
      .then(r => { if (!cancelled) setAudits(r.data) })
      .catch(e => { if (!cancelled) setError(errMsg(e, 'Erro ao carregar auditorias')) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [filter])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!userId) { setFormError('Escolha o funcionário'); return }
    setCreating(true)
    setFormError('')
    try {
      const r = await api.post('/api/punch-audits', { userId, periodStart: from, periodEnd: to })
      onOpen(r.data.id)
    } catch (e) {
      setFormError(errMsg(e, 'Erro ao abrir auditoria'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck size={20} className="text-orange-600" /> Auditoria de Ponto
          </h2>
          <p className="text-slate-500 text-sm">O sistema aponta as irregularidades do período; você classifica cada uma e conclui com um parecer.</p>
        </div>
        {!showForm && <Button onClick={() => setShowForm(true)}><Plus size={16} /> Abrir auditoria</Button>}
      </div>

      {showForm && (
        <form onSubmit={create} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <p className="text-sm font-semibold text-slate-900">Nova auditoria</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Funcionário</label>
              <select value={userId} onChange={e => setUserId(e.target.value)} className={inputCls}>
                <option value="">Selecione…</option>
                {employees.map(e => <option key={e.id} value={e.id}>{e.name}{e.unit ? ` (${e.unit})` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>De</label>
              <input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} className={inputCls} required />
            </div>
            <div>
              <label className={labelCls}>Até</label>
              <input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} className={inputCls} required />
            </div>
          </div>
          <p className="text-xs text-slate-500">Período de até 93 dias. Dias futuros e anteriores à admissão são ignorados.</p>
          {formError && <p className="text-sm text-red-600">{formError}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={creating}>Abrir e analisar</Button>
            <Button type="button" variant="ghost" onClick={() => { setShowForm(false); setFormError('') }}>Cancelar</Button>
          </div>
        </form>
      )}

      <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit">
        {([['OPEN', 'Abertas'], ['CLOSED', 'Concluídas'], ['', 'Todas']] as const).map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${filter === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}>
            {l}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner size="lg" className="text-orange-600" /></div>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : audits.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-12 text-center text-slate-500 text-sm">
          Nenhuma auditoria {filter === 'OPEN' ? 'aberta' : filter === 'CLOSED' ? 'concluída' : ''} por aqui.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
          {audits.map(a => (
            <button key={a.id} onClick={() => onOpen(a.id)}
              className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-slate-50 transition-colors">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-slate-900 text-sm">{a.user.name}</span>
                  {a.user.unit && <span className="text-xs text-slate-500">{a.user.unit}</span>}
                  {a.status === 'OPEN' ? <Badge variant="warning">Aberta</Badge> : <Badge variant="success">Concluída</Badge>}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {fmtDate(a.periodStart)} a {fmtDate(a.periodEnd)} · aberta em {fmtDateTime(a.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                {a.counts.total === 0 && <Badge variant="success">Sem irregularidades</Badge>}
                {a.status === 'OPEN' && a.counts.pending > 0 && <Badge>{a.counts.pending} pendente{a.counts.pending > 1 ? 's' : ''}</Badge>}
                {a.counts.irregular > 0 && <Badge variant="danger">{a.counts.irregular} irregular{a.counts.irregular > 1 ? 'es' : ''}</Badge>}
                {a.counts.justified > 0 && <Badge variant="success">{a.counts.justified} justificado{a.counts.justified > 1 ? 's' : ''}</Badge>}
              </div>
              <ChevronRight size={16} className="text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────── Detalhe ───────────────────────────────

function AuditDetailView({ id, onBack }: { id: string; onBack: () => void }) {
  const [audit, setAudit] = useState<AuditDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [onlyPending, setOnlyPending] = useState(false)
  const [conclusion, setConclusion] = useState('')

  const [editing, setEditing] = useState<{ id: string; status: 'JUSTIFIED' | 'IRREGULAR' } | null>(null)
  const [noteDraft, setNoteDraft] = useState('')

  useEffect(() => {
    let cancelled = false
    api.get(`/api/punch-audits/${id}`)
      .then(r => { if (!cancelled) setAudit(r.data) })
      .catch(e => { if (!cancelled) setError(errMsg(e, 'Erro ao carregar auditoria')) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [id])

  const counts = useMemo(() => {
    const f = audit?.findings ?? []
    return {
      total: f.length,
      pending: f.filter(x => x.status === 'PENDING').length,
      irregular: f.filter(x => x.status === 'IRREGULAR').length,
      justified: f.filter(x => x.status === 'JUSTIFIED').length,
    }
  }, [audit])

  const grouped = useMemo(() => {
    const map = new Map<string, Finding[]>()
    for (const f of audit?.findings ?? []) {
      if (onlyPending && f.status !== 'PENDING') continue
      const k = f.date.slice(0, 10)
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(f)
    }
    return [...map.entries()]
  }, [audit, onlyPending])

  if (loading) return <div className="flex justify-center py-12"><Spinner size="lg" className="text-orange-600" /></div>
  if (!audit) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft size={16} /> Voltar</Button>
        <p className="text-sm text-red-600">{error || 'Auditoria não encontrada'}</p>
      </div>
    )
  }

  const isOpen = audit.status === 'OPEN'
  const sheetTotal = audit.sheet.reduce((sum, r) => sum + (r.workedMinutes ?? 0), 0)

  async function run(key: string, fn: () => Promise<any>, fallback: string) {
    setBusy(key)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(errMsg(e, fallback))
    } finally {
      setBusy(null)
    }
  }

  const saveFinding = (findingId: string, status: FindingStatus, note?: string) =>
    run(findingId, async () => {
      const r = await api.patch(`/api/punch-audits/${id}/findings/${findingId}`, { status, note })
      setAudit(a => a && { ...a, findings: a.findings.map(f => f.id === findingId ? { ...f, ...r.data } : f) })
      setEditing(null)
      setNoteDraft('')
    }, 'Erro ao salvar')

  const reanalyze = () => run('reanalyze', async () => {
    const r = await api.post(`/api/punch-audits/${id}/reanalyze`)
    setAudit(r.data)
  }, 'Erro ao reanalisar')

  const close = () => run('close', async () => {
    const r = await api.post(`/api/punch-audits/${id}/close`, { conclusion })
    setAudit(r.data)
  }, 'Erro ao concluir')

  const remove = () => {
    if (!confirm(`Excluir esta auditoria de ${audit.user.name}? Essa ação não pode ser desfeita.`)) return
    run('delete', async () => {
      await api.delete(`/api/punch-audits/${id}`)
      onBack()
    }, 'Erro ao excluir')
  }

  function exportPdf() {
    if (!audit) return
    const doc = new jsPDF({ format: 'a4', unit: 'mm' })
    const W = doc.internal.pageSize.getWidth()
    const H = doc.internal.pageSize.getHeight()
    const who = `${pdfText(audit.user.name)}${audit.user.unit ? ` (${audit.user.unit})` : ''}`
    const period = `${fmtDate(audit.periodStart)} a ${fmtDate(audit.periodEnd)}`
    const headStyles = { fillColor: [245, 245, 245] as [number, number, number], textColor: [40, 40, 40] as [number, number, number], fontStyle: 'bold' as const, lineWidth: 0.3, lineColor: [200, 200, 200] as [number, number, number], fontSize: 8.5 }
    // páginas seguintes: cabeçalho curto com colaborador e período
    const pageHeader = (d: any) => {
      if (d.pageNumber === 1) return
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(110, 110, 110)
      doc.text(`Auditoria de Ponto · ${who} · ${period}`, 14, 10)
    }
    const sectionTitle = (title: string) => {
      let y = (doc as any).lastAutoTable.finalY + 9
      if (y > H - 30) { doc.addPage(); y = 18 }
      doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(40, 40, 40)
      doc.text(title, 14, y)
      return y + 3
    }

    doc.setFontSize(15); doc.setFont('helvetica', 'bold'); doc.setTextColor(40, 40, 40)
    doc.text('Auditoria de Ponto', 14, 18)
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(80, 80, 80)
    doc.text('Ampere Soluções em Energia Solar', 14, 24)
    doc.text(`Situação: ${isOpen ? 'Aberta' : 'Concluída'}`, W - 14, 18, { align: 'right' })

    const info: [string, string][] = [
      ['Colaborador', who],
      ['Período', period],
      ['Aberta por', `${audit.names[audit.openedBy] ?? '—'} em ${fmtDateTime(audit.createdAt)}`],
      ['Dias com ponto / horas', `${audit.stats.daysWithPunch} dias · ${fmtMinutes(sheetTotal)} trabalhadas`],
      ['Itens', `${counts.total} no total · ${counts.irregular} irregular(es) · ${counts.justified} justificado(s) · ${counts.pending} pendente(s)`],
    ]
    if (!isOpen) info.push(['Concluída por', `${audit.names[audit.closedBy ?? ''] ?? '—'} em ${fmtDateTime(audit.closedAt!)}`])
    autoTable(doc, {
      startY: 30, body: info, theme: 'plain',
      styles: { fontSize: 9, cellPadding: 1.2, textColor: [40, 40, 40] },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45 } },
    })

    // ── Folha de ponto: uma linha por dia, batidas em colunas
    const cell = (p?: SheetPunch) => (p ? `${p.time}${p.adjusted ? '*' : ''}` : '—')
    const sheetRows = audit.sheet
    autoTable(doc, {
      startY: sectionTitle('Folha de ponto'),
      margin: { top: 16, left: 14, right: 14 },
      head: [['Data', 'Entrada', 'Saída almoço', 'Retorno', 'Saída', 'Horas', 'Observação']],
      body: sheetRows.map(r => [
        fmtDayWithWeekday(r.date),
        cell(r.punches.ENTRADA), cell(r.punches.SAIDA_ALMOCO), cell(r.punches.RETORNO_ALMOCO), cell(r.punches.SAIDA),
        r.workedMinutes != null ? fmtMinutes(r.workedMinutes) : '—',
        pdfText([...r.notes, ...r.extraPunches.map(x => `+ ${PUNCH_LABEL[x.type]} ${x.time}${x.adjusted ? '*' : ''}`)].join(' · ')),
      ]),
      foot: [['Total', '', '', '', '', fmtMinutes(sheetTotal), '']],
      headStyles,
      footStyles: { ...headStyles },
      styles: { fontSize: 8, cellPadding: 1.4, valign: 'middle', lineWidth: 0.2, lineColor: [220, 220, 220], textColor: [40, 40, 40] },
      columnStyles: { 0: { cellWidth: 27 }, 1: { cellWidth: 16, halign: 'center' }, 2: { cellWidth: 20, halign: 'center' }, 3: { cellWidth: 16, halign: 'center' }, 4: { cellWidth: 16, halign: 'center' }, 5: { cellWidth: 15, halign: 'center' } },
      didParseCell: d => {
        if (d.section !== 'body') return
        const r = sheetRows[d.row.index]
        if (r.kind === 'feriado' || r.kind === 'fim_de_semana' || r.kind === 'facultativo' || r.kind === 'afastamento') {
          d.cell.styles.fillColor = [246, 246, 246]; d.cell.styles.textColor = [110, 110, 110]
        }
        if (r.kind === 'sem_ponto') d.cell.styles.textColor = [200, 30, 30]
        if (d.column.index >= 1 && d.column.index <= 4 && typeof d.cell.raw === 'string' && d.cell.raw.endsWith('*')) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.textColor = [194, 65, 12] }
      },
      didDrawPage: pageHeader,
    })
    let y = (doc as any).lastAutoTable.finalY + 5
    if (y > H - 15) { doc.addPage(); y = 18 }
    doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(110, 110, 110)
    doc.text('* Horário lançado/alterado por solicitação de ajuste aprovada.', 14, y)
    ;(doc as any).lastAutoTable.finalY = y

    // ── Irregularidades
    autoTable(doc, {
      startY: sectionTitle('Irregularidades apontadas'),
      margin: { top: 16, left: 14, right: 14 },
      head: [['Data', 'Tipo', 'Descrição', 'Resultado', 'Observação']],
      body: audit.findings.length ? audit.findings.map(f => [
        fmtDayWithWeekday(f.date),
        `${TYPE_LABEL[f.type] ?? f.type}\n(${SEVERITY[f.severity].label})`,
        pdfText(f.description),
        f.status === 'JUSTIFIED' ? 'Justificado' : f.status === 'IRREGULAR' ? 'Irregular' : 'Pendente',
        pdfText(f.note ?? ''),
      ]) : [['—', '—', 'Nenhuma irregularidade encontrada no período.', '—', '']],
      headStyles,
      styles: { fontSize: 8, cellPadding: 1.8, valign: 'top', lineWidth: 0.2, lineColor: [220, 220, 220] },
      columnStyles: { 0: { cellWidth: 27 }, 1: { cellWidth: 27 }, 3: { cellWidth: 20 }, 4: { cellWidth: 38 } },
      didDrawPage: pageHeader,
    })

    if (audit.conclusion) {
      const lines = doc.splitTextToSize(pdfText(audit.conclusion), W - 28)
      let cy = sectionTitle('Parecer') + 3
      doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(40, 40, 40)
      if (cy + lines.length * 4 > H - 10) { doc.addPage(); cy = 18 }
      doc.text(lines, 14, cy)
    }

    // numeração de páginas
    const pages = doc.getNumberOfPages()
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i)
      doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(140, 140, 140)
      doc.text(`Página ${i} de ${pages}`, W - 14, H - 8, { align: 'right' })
    }

    const safeName = audit.user.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_')
    doc.save(`auditoria_${safeName}_${audit.periodStart.slice(0, 10)}_a_${audit.periodEnd.slice(0, 10)}.pdf`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft size={16} /> Auditorias</Button>
        <div className="flex gap-2 flex-wrap">
          {isOpen && (
            <Button variant="secondary" size="sm" onClick={reanalyze} loading={busy === 'reanalyze'}
              title="Refaz a análise (ex.: depois de corrigir pontos). O que você já classificou é mantido.">
              <RefreshCw size={14} /> Reanalisar
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={exportPdf}><Download size={14} /> PDF</Button>
          {isOpen && <Button variant="danger" size="sm" onClick={remove} loading={busy === 'delete'}><Trash2 size={14} /> Excluir</Button>}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">{audit.user.name}</h2>
              {isOpen ? <Badge variant="warning">Aberta</Badge> : <Badge variant="success">Concluída</Badge>}
            </div>
            <p className="text-sm text-slate-500 flex items-center gap-1.5 mt-0.5">
              <CalendarDays size={14} /> {fmtDate(audit.periodStart)} a {fmtDate(audit.periodEnd)}
              {audit.user.unit && <> · {audit.user.unit}</>}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Aberta por {audit.names[audit.openedBy] ?? '—'} em {fmtDateTime(audit.createdAt)} · analisada em {fmtDateTime(audit.analyzedAt)}
            </p>
          </div>
          <div className="text-right text-sm text-slate-600">
            <p className="flex items-center gap-1.5 justify-end"><Clock size={14} /> {fmtMinutes(audit.stats.workedMinutes)} trabalhadas</p>
            <p className="text-xs text-slate-500">{audit.stats.daysWithPunch} dia(s) com ponto · jornada de {audit.user.contractHours}h</p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          {[
            { label: 'Itens apontados', value: counts.total, cls: 'text-slate-900' },
            { label: 'Pendentes', value: counts.pending, cls: counts.pending ? 'text-orange-600' : 'text-slate-900' },
            { label: 'Irregulares', value: counts.irregular, cls: counts.irregular ? 'text-red-600' : 'text-slate-900' },
            { label: 'Justificados', value: counts.justified, cls: counts.justified ? 'text-emerald-700' : 'text-slate-900' },
          ].map(s => (
            <div key={s.label} className="bg-slate-50 rounded-xl px-3 py-2">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className={`text-xl font-bold ${s.cls}`}>{s.value}</p>
            </div>
          ))}
        </div>
      </div>

      <SheetTable sheet={audit.sheet} total={sheetTotal} />

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

      <div className="bg-white border border-slate-200 rounded-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Itens da auditoria</p>
          {counts.total > 0 && (
            <label className="text-xs text-slate-600 flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} className="accent-orange-600" />
              Só pendentes
            </label>
          )}
        </div>

        {counts.total === 0 ? (
          <div className="flex flex-col items-center py-10 gap-2 text-slate-500">
            <CheckCircle2 size={24} className="text-emerald-700" />
            <p className="text-sm">Nenhuma irregularidade encontrada no período.</p>
          </div>
        ) : grouped.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">Nenhum item pendente.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {grouped.map(([day, items]) => (
              <div key={day} className="px-4 py-3">
                <p className="text-xs font-semibold text-slate-700 mb-2">{fmtDayWithWeekday(items[0].date)}</p>
                <div className="space-y-2">
                  {items.map(f => (
                    <div key={f.id} className="border border-slate-200 rounded-xl p-3">
                      <div className="flex flex-wrap items-start gap-2">
                        <Badge variant={SEVERITY[f.severity].variant}>{SEVERITY[f.severity].icon} {TYPE_LABEL[f.type] ?? f.type}</Badge>
                        <p className="text-sm text-slate-700 flex-1 min-w-[200px]">{f.description}</p>
                        {statusBadge(f.status)}
                      </div>

                      {f.status !== 'PENDING' && (
                        <div className="mt-2 text-xs text-slate-500 flex flex-wrap items-center gap-x-2">
                          {f.note && <span className="text-slate-700">“{f.note}”</span>}
                          <span>— {audit.names[f.reviewedBy ?? ''] ?? 'gestor'}{f.reviewedAt ? `, ${fmtDateTime(f.reviewedAt)}` : ''}</span>
                          {isOpen && (
                            <button onClick={() => saveFinding(f.id, 'PENDING')} disabled={busy === f.id}
                              className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 ml-auto">
                              <Undo2 size={12} /> desfazer
                            </button>
                          )}
                        </div>
                      )}

                      {isOpen && f.status === 'PENDING' && (
                        editing?.id === f.id ? (
                          <div className="mt-3 space-y-2">
                            <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value)} rows={2} autoFocus
                              placeholder={editing.status === 'JUSTIFIED' && f.severity !== 'INFO' ? 'Justificativa (obrigatória). Ex.: estava em visita técnica, atestado entregue…' : 'Observação (opcional)'}
                              className={inputCls} />
                            <div className="flex gap-2">
                              <Button size="sm" variant={editing.status === 'JUSTIFIED' ? 'success' : 'danger'} loading={busy === f.id}
                                disabled={editing.status === 'JUSTIFIED' && f.severity !== 'INFO' && !noteDraft.trim()}
                                onClick={() => saveFinding(f.id, editing.status, noteDraft)}>
                                Confirmar {editing.status === 'JUSTIFIED' ? 'justificado' : 'irregular'}
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => { setEditing(null); setNoteDraft('') }}>Cancelar</Button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2 flex gap-2">
                            <Button size="sm" variant="secondary" onClick={() => { setEditing({ id: f.id, status: 'JUSTIFIED' }); setNoteDraft('') }}>
                              <CheckCircle2 size={14} className="text-emerald-700" /> Justificado
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => { setEditing({ id: f.id, status: 'IRREGULAR' }); setNoteDraft('') }}>
                              <XCircle size={14} className="text-red-600" /> Irregular
                            </Button>
                          </div>
                        )
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Parecer</p>
        {isOpen ? (
          <div className="space-y-2">
            <textarea value={conclusion} onChange={e => setConclusion(e.target.value)} rows={3} className={inputCls}
              placeholder="Resumo da auditoria e providências. Ex.: 2 faltas sem justificativa serão descontadas; funcionário orientado sobre a selfie." />
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={close} loading={busy === 'close'} disabled={counts.pending > 0 || conclusion.trim().length < 10}>
                <ShieldCheck size={16} /> Concluir auditoria
              </Button>
              {counts.pending > 0 && <span className="text-xs text-slate-500">Classifique os {counts.pending} item(ns) pendente(s) antes de concluir.</span>}
            </div>
          </div>
        ) : (
          <div>
            <p className="text-sm text-slate-800 whitespace-pre-wrap">{audit.conclusion}</p>
            <p className="text-xs text-slate-500 mt-2">
              Concluída por {audit.names[audit.closedBy ?? ''] ?? '—'} em {fmtDateTime(audit.closedAt!)}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────── Folha de ponto ───────────────────────────────

function SheetTable({ sheet, total }: { sheet: SheetRow[]; total: number }) {
  const [open, setOpen] = useState(true)
  const hasAdjusted = sheet.some(r => PUNCH_ORDER.some(t => r.punches[t]?.adjusted) || r.extraPunches.some(x => x.adjusted))

  const rowCls = (r: SheetRow) =>
    r.kind === 'sem_ponto' ? 'text-red-700'
      : r.kind === 'feriado' || r.kind === 'fim_de_semana' || r.kind === 'facultativo' || r.kind === 'afastamento' ? 'bg-slate-50 text-slate-500'
      : 'text-slate-800'

  const punchCell = (p?: SheetPunch) => p
    ? (
      <span className="inline-flex items-center gap-1">
        <span className={p.adjusted ? 'font-semibold text-orange-700' : ''}>{p.time}</span>
        {p.adjusted && (
          <span title="Lançado/alterado por solicitação de ajuste aprovada"
            className="text-[10px] font-semibold uppercase tracking-wide bg-orange-50 text-orange-700 border border-orange-200 rounded px-1">
            Ajuste
          </span>
        )}
      </span>
    )
    : <span className="text-slate-300">—</span>

  return (
    <div className="bg-white border border-slate-200 rounded-2xl">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 border-b border-slate-100 text-left">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
          <CalendarDays size={13} /> Folha de ponto
        </span>
        <span className="text-xs text-slate-500 flex items-center gap-2">
          {sheet.length} dia(s) · {fmtMinutes(total)} trabalhadas
          <ChevronRight size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>
      {open && (
        sheet.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-6">Sem dias para mostrar no período.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-slate-500 border-b border-slate-100">
                  <th className="text-left font-medium px-4 py-2">Data</th>
                  {PUNCH_ORDER.map(t => <th key={t} className="text-left font-medium px-2 py-2">{PUNCH_LABEL[t]}</th>)}
                  <th className="text-left font-medium px-2 py-2">Horas</th>
                  <th className="text-left font-medium px-2 py-2">Observação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sheet.map(r => (
                  <tr key={r.date} className={rowCls(r)}>
                    <td className="px-4 py-1.5 whitespace-nowrap">{WEEKDAYS[r.weekday]}, {fmtDate(r.date)}</td>
                    {PUNCH_ORDER.map(t => <td key={t} className="px-2 py-1.5 whitespace-nowrap tabular-nums">{punchCell(r.punches[t])}</td>)}
                    <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">{r.workedMinutes != null ? fmtMinutes(r.workedMinutes) : '—'}</td>
                    <td className="px-2 py-1.5 text-xs">
                      {[...r.notes, ...r.extraPunches.map(x => `+ ${PUNCH_LABEL[x.type]} ${x.time}${x.adjusted ? ' (ajuste)' : ''}`)].join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 font-semibold text-slate-900">
                  <td className="px-4 py-2" colSpan={5}>Total</td>
                  <td className="px-2 py-2 tabular-nums">{fmtMinutes(total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            {hasAdjusted && (
              <p className="text-xs text-slate-500 px-4 py-2 border-t border-slate-100">
                <span className="font-semibold text-orange-700">Ajuste</span> = horário lançado/alterado por solicitação de ajuste aprovada.
              </p>
            )}
          </div>
        )
      )}
    </div>
  )
}
