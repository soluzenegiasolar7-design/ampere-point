import { useEffect, useState } from 'react'
import { FileText, AlertCircle, Umbrella, Coffee, Clock, TrendingUp, Upload, Check, X, Pencil, Trash2, Search, Wrench, CalendarDays, PenLine
} from 'lucide-react'
import { api } from '../../services/api'
import { partialSuffix } from '../../utils/absence'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'
import { HourBankList } from '../../components/shared/HourBankList'
import HolidaysPanel from './HolidaysPanel'
import SignaturesPanel from './SignaturesPanel'
import VacationRuleCheck from '../Ferias/VacationRuleCheck'

type HRTab = 'holerites' | 'ausencias' | 'ferias' | 'folgas' | 'ajustes' | 'banco' | 'feriados' | 'assinaturas'

const ABSENCE_LABEL: Record<string, string> = { FALTA: 'Falta', ATESTADO: 'Atestado', ABONADA: 'Abonada' }

const MONTHS = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez']

function statusBadge(s: string) {
  if (s === 'APPROVED') return <Badge variant="success">Aprovado</Badge>
  if (s === 'REJECTED') return <Badge variant="danger">Rejeitado</Badge>
  return <Badge variant="warning">Pendente</Badge>
}

// Campos "somente data" chegam como meia-noite UTC; formatar em UTC evita mostrar o dia anterior.
function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
}

function fmtHours(h: number) {
  const sign = h > 0 ? '+' : h < 0 ? '−' : ''
  return `${sign}${Math.abs(h).toFixed(1).replace('.', ',')}h`
}

interface Employee { id: string; name: string; unit?: string }

interface Props {
  employees: Employee[]
}

const inputCls = 'bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 w-full'
const labelCls = 'text-xs text-slate-500 block mb-1'

export default function HRPanel({ employees }: Props) {
  const [tab, setTab] = useState<HRTab>('holerites')
  const [loading, setLoading] = useState(false)

  // Holerites
  const [payslipUserId, setPayslipUserId] = useState('')
  const [payslipMonth, setPayslipMonth] = useState(String(new Date().getMonth() + 1))
  const [payslipYear, setPayslipYear] = useState(String(new Date().getFullYear()))
  const [payslipFile, setPayslipFile] = useState<File | null>(null)
  const [payslipMsg, setPayslipMsg] = useState('')
  const [payslipLoading, setPayslipLoading] = useState(false)

  // Ausências
  const [absences, setAbsences] = useState<any[]>([])
  const [absUserId, setAbsUserId] = useState('')
  const [absDate, setAbsDate] = useState('')
  const [absEnd, setAbsEnd] = useState('')
  const [absFile, setAbsFile] = useState<File | null>(null)
  const [absMsg, setAbsMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [absSaving, setAbsSaving] = useState(false)
  const [absType, setAbsType] = useState('FALTA')
  const [absDuration, setAbsDuration] = useState<'DIA' | 'MEIO' | 'HORARIO'>('DIA')
  const [absHalf, setAbsHalf] = useState<'MANHA' | 'TARDE'>('MANHA')
  const [absStart, setAbsStart] = useState('')
  const [absFinish, setAbsFinish] = useState('')
  const [absReason, setAbsReason] = useState('')

  // Férias
  const [vacations, setVacations] = useState<any[]>([])
  const [vacUserId, setVacUserId] = useState('')
  const [vacStart, setVacStart] = useState('')
  const [vacEnd, setVacEnd] = useState('')
  const [vacNotes, setVacNotes] = useState('')

  // Folgas
  const [dayOffs, setDayOffs] = useState<any[]>([])
  const [doffUserId, setDoffUserId] = useState('')
  const [doffDate, setDoffDate] = useState('')
  const [doffReason, setDoffReason] = useState('')
  const [doffBalance, setDoffBalance] = useState<{ balanceHours: number; contractHours: number } | null>(null)
  const [doffMsg, setDoffMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [doffSaving, setDoffSaving] = useState(false)

  // Ajustes
  const [adjustments, setAdjustments] = useState<any[]>([])
  const [adjFilter, setAdjFilter] = useState('PENDING')

  // Correção direta de ponto
  const [corrUserId, setCorrUserId] = useState('')
  const [corrDate, setCorrDate] = useState(new Date().toISOString().slice(0, 10))
  const [corrEntries, setCorrEntries] = useState<any[]>([])
  const [corrLoading, setCorrLoading] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTime, setEditingTime] = useState('')

  // Banco de horas
  const [hourBank, setHourBank] = useState<any[]>([])
  const [bankFrom, setBankFrom] = useState(() => {
    const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10)
  })
  const [bankTo, setBankTo] = useState(() => new Date().toISOString().slice(0, 10))
  const [bankAdjUserId, setBankAdjUserId] = useState('')
  const [bankAdjHours, setBankAdjHours] = useState('')
  const [bankAdjDate, setBankAdjDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [bankAdjReason, setBankAdjReason] = useState('')
  const [bankAdjLoading, setBankAdjLoading] = useState(false)

  useEffect(() => { loadTab() }, [tab, adjFilter])

  async function loadTab() {
    setLoading(true)
    try {
      if (tab === 'ausencias') {
        const r = await api.get('/api/absences')
        setAbsences(r.data)
      } else if (tab === 'ferias') {
        const r = await api.get('/api/vacations')
        setVacations(r.data)
      } else if (tab === 'folgas') {
        const r = await api.get('/api/day-offs')
        setDayOffs(r.data)
      } else if (tab === 'ajustes') {
        const r = await api.get(`/api/time-adjustments?status=${adjFilter}`)
        setAdjustments(r.data)
      } else if (tab === 'banco') {
        const r = await api.get(`/api/hour-bank/team?dateFrom=${bankFrom}&dateTo=${bankTo}`)
        setHourBank(r.data)
      }
    } catch {}
    setLoading(false)
  }

  async function uploadPayslip(e: React.FormEvent) {
    e.preventDefault()
    if (!payslipFile || !payslipUserId) return
    setPayslipLoading(true)
    setPayslipMsg('')
    const fd = new FormData()
    fd.append('userId', payslipUserId)
    fd.append('month', payslipMonth)
    fd.append('year', payslipYear)
    fd.append('file', payslipFile)
    try {
      await api.post('/api/payslips', fd)
      setPayslipMsg('Holerite enviado com sucesso!')
      setPayslipFile(null)
    } catch {
      setPayslipMsg('Erro ao enviar holerite')
    } finally {
      setPayslipLoading(false)
    }
  }

  async function createAbsence(e: React.FormEvent) {
    e.preventDefault()
    setAbsMsg(null)
    const wholeDay = absDuration === 'DIA'
    if (absDuration === 'HORARIO' && absFinish <= absStart) { setAbsMsg({ ok: false, text: 'A hora final precisa ser depois da hora de início' }); return }
    if (wholeDay && absEnd && absEnd < absDate) { setAbsMsg({ ok: false, text: 'A data final não pode ser antes da inicial' }); return }
    if (absFile && absFile.size > 10 * 1024 * 1024) { setAbsMsg({ ok: false, text: 'Arquivo muito grande (máximo 10 MB)' }); return }
    setAbsSaving(true)
    try {
      const fd = new FormData()
      fd.append('userId', absUserId)
      fd.append('date', absDate)
      if (wholeDay && absEnd && absEnd !== absDate) fd.append('endDate', absEnd)
      if (absDuration === 'MEIO') fd.append('partial', absHalf)
      if (absDuration === 'HORARIO') { fd.append('partial', 'HORARIO'); fd.append('startTime', absStart); fd.append('endTime', absFinish) }
      fd.append('type', absType)
      if (absReason) fd.append('reason', absReason)
      if (absFile) fd.append('attachment', absFile)
      const { data } = await api.post('/api/absences', fd)
      const label = ABSENCE_LABEL[absType] ?? absType
      const just = wholeDay && absType !== 'FALTA' ? ` · ${data.scheduledDays} dia(s) da escala justificado(s)` : ''
      setAbsMsg({ ok: true, text: `Lançamento salvo: ${label}${wholeDay ? ` · ${data.calendarDays} dia(s)` : partialSuffix(data)}${just}${data.replaced ? ' · substituiu o lançamento anterior deste dia' : ''}` })
      setAbsDate(''); setAbsEnd(''); setAbsStart(''); setAbsFinish(''); setAbsReason(''); setAbsFile(null)
      const inp = document.getElementById('abs-file') as HTMLInputElement | null; if (inp) inp.value = ''
      loadTab()
    } catch (err: any) {
      setAbsMsg({ ok: false, text: err?.response?.data?.error ?? 'Não foi possível lançar' })
    } finally { setAbsSaving(false) }
  }

  async function createVacation(e: React.FormEvent) {
    e.preventDefault()
    try {
      await api.post('/api/vacations', { userId: vacUserId, startDate: vacStart, endDate: vacEnd, notes: vacNotes || undefined })
      setVacStart(''); setVacEnd(''); setVacNotes(''); loadTab()
    } catch {}
  }

  async function loadDoffBalance(userId: string) {
    setDoffBalance(null)
    if (!userId) return
    try {
      const r = await api.get(`/api/hour-bank/user/${userId}`)
      setDoffBalance({ balanceHours: r.data.balanceHours, contractHours: r.data.contractHours })
    } catch {}
  }

  useEffect(() => { loadDoffBalance(doffUserId) }, [doffUserId])

  async function createDayOff(e: React.FormEvent) {
    e.preventDefault()
    setDoffSaving(true); setDoffMsg(null)
    try {
      await api.post('/api/day-offs', { userId: doffUserId, date: doffDate, reason: doffReason || undefined })
      const hours = doffBalance?.contractHours ?? 8
      setDoffMsg({ ok: true, text: `Folga lançada. ${fmtHours(-hours)} descontadas do banco de horas.` })
      setDoffDate(''); setDoffReason('')
      loadDoffBalance(doffUserId); loadTab()
    } catch (err: any) {
      setDoffMsg({ ok: false, text: err.response?.data?.error || 'Não foi possível lançar a folga' })
    } finally { setDoffSaving(false) }
  }

  async function cancelDayOff(id: string) {
    if (!window.confirm('Cancelar esta folga? As horas descontadas voltam para o banco de horas.')) return
    await reviewItem('/api/day-offs', id, 'REJECTED')
    loadDoffBalance(doffUserId)
  }

  async function openAbsenceAttachment(id: string) {
    try {
      const r = await api.get(`/api/absences/${id}/attachment`, { responseType: 'blob' })
      const url = URL.createObjectURL(r.data)
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      window.alert('Não foi possível abrir o anexo')
    }
  }

  const brtTime = (ts: string) =>
    new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' })

  async function loadCorrEntries() {
    if (!corrUserId || !corrDate) return
    setCorrLoading(true)
    try {
      const r = await api.get(`/api/time-entries/user/${corrUserId}?date=${corrDate}T12:00:00Z`)
      setCorrEntries(r.data)
    } catch {} finally { setCorrLoading(false) }
  }

  async function deleteEntryDirect(id: string) {
    if (!window.confirm('Deletar este ponto? O funcionário poderá bater novamente.')) return
    try {
      await api.delete(`/api/time-entries/${id}`)
      setCorrEntries(prev => prev.filter(e => e.id !== id))
    } catch {}
  }

  async function saveEntryTime(id: string) {
    if (!editingTime) return
    try {
      await api.patch(`/api/time-entries/${id}`, { timestamp: `${corrDate}T${editingTime}:00-03:00` })
      setEditingId(null)
      loadCorrEntries()
    } catch {}
  }

  async function reviewItem(endpoint: string, id: string, status: 'APPROVED' | 'REJECTED') {
    try {
      await api.patch(`${endpoint}/${id}/review`, { status })
      loadTab()
    } catch {}
  }

  async function createBankAdjustment(e: React.FormEvent) {
    e.preventDefault()
    if (!bankAdjUserId || !bankAdjHours || !bankAdjReason) return
    setBankAdjLoading(true)
    try {
      await api.post('/api/hour-bank/adjustments', {
        userId: bankAdjUserId,
        minutes: Math.round(Number(bankAdjHours) * 60),
        date: bankAdjDate,
        reason: bankAdjReason,
      })
      setBankAdjHours(''); setBankAdjReason('')
      loadTab()
    } catch {} finally { setBankAdjLoading(false) }
  }

  const TABS_HR: { id: HRTab; label: string; icon: React.ReactNode }[] = [
    { id: 'holerites', label: 'Holerites', icon: <FileText size={13} /> },
    { id: 'ausencias', label: 'Ausências', icon: <AlertCircle size={13} /> },
    { id: 'ferias',    label: 'Férias',    icon: <Umbrella size={13} /> },
    { id: 'folgas',    label: 'Folgas',    icon: <Coffee size={13} /> },
    { id: 'ajustes',   label: 'Ajustes',   icon: <Clock size={13} /> },
    { id: 'banco',     label: 'Banco H.',  icon: <TrendingUp size={13} /> },
    { id: 'feriados',  label: 'Feriados',  icon: <CalendarDays size={13} /> },
    { id: 'assinaturas', label: 'Assinaturas', icon: <PenLine size={13} /> },
  ]

  return (
    <div className="space-y-4">
      {/* Sub-tabs */}
      <div className="flex gap-1 flex-wrap">
        {TABS_HR.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              tab === t.id ? 'bg-orange-600 text-black' : 'bg-slate-50 text-slate-500 hover:text-slate-900'
            }`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {loading && <div className="flex justify-center py-8"><Spinner /></div>}

      {/* ── HOLERITES ── */}
      {!loading && tab === 'holerites' && (
        <div className="space-y-4">
          <form onSubmit={uploadPayslip} className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Upload size={14} className="text-orange-600" /> Enviar Holerite
            </p>
            <div>
              <label className={labelCls}>Funcionário</label>
              <select value={payslipUserId} onChange={e => setPayslipUserId(e.target.value)} className={inputCls} required>
                <option value="">Selecionar...</option>
                {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Mês</label>
                <select value={payslipMonth} onChange={e => setPayslipMonth(e.target.value)} className={inputCls}>
                  {MONTHS.map((m, i) => <option key={i} value={String(i + 1)}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Ano</label>
                <input type="number" value={payslipYear} onChange={e => setPayslipYear(e.target.value)} className={inputCls} min="2020" max="2035" />
              </div>
            </div>
            <div>
              <label className={labelCls}>Arquivo PDF</label>
              <input type="file" accept=".pdf" onChange={e => setPayslipFile(e.target.files?.[0] || null)}
                className="w-full text-sm text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-orange-100 file:text-orange-600 file:text-xs hover:file:bg-orange-100 cursor-pointer" />
            </div>
            {payslipMsg && (
              <p className={`text-xs ${payslipMsg.includes('sucesso') ? 'text-green-700' : 'text-red-600'}`}>{payslipMsg}</p>
            )}
            <Button type="submit" size="sm" loading={payslipLoading}><Upload size={14} /> Enviar</Button>
          </form>
        </div>
      )}

      {/* ── AUSÊNCIAS ── */}
      {!loading && tab === 'ausencias' && (
        <div className="space-y-4">
          <form onSubmit={createAbsence} className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Lançar Ausência</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Funcionário</label>
                <select value={absUserId} onChange={e => setAbsUserId(e.target.value)} className={inputCls} required>
                  <option value="">Selecionar...</option>
                  {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Tipo</label>
                <select value={absType} onChange={e => setAbsType(e.target.value)} className={inputCls}>
                  <option value="FALTA">Falta</option>
                  <option value="ATESTADO">Atestado</option>
                  <option value="ABONADA">Abonada</option>
                </select>
              </div>
              <div className="col-span-2">
                <span className={labelCls}>Duração</span>
                <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-200 p-1" role="group" aria-label="Duração da ausência">
                  {([['DIA', 'Dia inteiro'], ['MEIO', 'Meio expediente'], ['HORARIO', 'Por horário']] as const).map(([id, label]) => (
                    <button key={id} type="button" aria-pressed={absDuration === id} onClick={() => setAbsDuration(id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${absDuration === id ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div className={absDuration === 'HORARIO' ? 'col-span-2' : ''}><label className={labelCls}>{absDuration === 'DIA' ? 'Data inicial' : 'Data'}</label><input type="date" value={absDate} onChange={e => { setAbsDate(e.target.value); if (!absEnd || absEnd < e.target.value) setAbsEnd(e.target.value) }} className={inputCls} required /></div>
              {absDuration === 'MEIO' && (
                <div>
                  <label className={labelCls}>Período da ausência</label>
                  <select value={absHalf} onChange={e => setAbsHalf(e.target.value as 'MANHA' | 'TARDE')} className={inputCls}>
                    <option value="MANHA">Manhã</option>
                    <option value="TARDE">Tarde</option>
                  </select>
                </div>
              )}
              {absDuration === 'HORARIO' && (
                <>
                  <div><label className={labelCls}>Hora de início</label><input type="time" value={absStart} onChange={e => setAbsStart(e.target.value)} className={inputCls} required /></div>
                  <div><label className={labelCls}>Hora final</label><input type="time" value={absFinish} onChange={e => setAbsFinish(e.target.value)} className={inputCls} required /></div>
                </>
              )}
              {absDuration === 'DIA' && <div><label className={labelCls}>Data final</label><input type="date" value={absEnd} min={absDate || undefined} onChange={e => setAbsEnd(e.target.value)} className={inputCls} /></div>}
            </div>
            <div>
              <label className={labelCls}>Atestado / documento (foto ou PDF, opcional)</label>
              <input id="abs-file" type="file" accept="image/*,application/pdf" onChange={e => setAbsFile(e.target.files?.[0] ?? null)}
                className="w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-orange-50 file:px-3 file:py-2 file:text-orange-700 file:font-semibold" />
            </div>
            <input type="text" placeholder="Motivo (opcional)" value={absReason} onChange={e => setAbsReason(e.target.value)} className={inputCls} />
            {absDuration !== 'DIA' && <p className="text-xs text-slate-500">Só o período ausente deixa de ser cobrado no banco de horas; o restante da jornada continua valendo.</p>}
            {absDuration === 'DIA' && absType !== 'FALTA' && <p className="text-xs text-slate-500">Os dias da escala (seg. a sex., fora feriados) dentro do período ficam justificados e não contam como horas devedoras.</p>}
            {absMsg && <p className={`text-xs ${absMsg.ok ? 'text-green-700' : 'text-red-600'}`}>{absMsg.text}</p>}
            <Button type="submit" size="sm" loading={absSaving}>Lançar</Button>
          </form>
          <div className="space-y-2">
            {absences.map((a: any) => (
              <div key={a.id} className="flex items-center justify-between bg-slate-50 rounded-xl p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{a.user?.name}</p>
                  <p className="text-xs text-slate-500">{fmtDate(a.date)}{a.endDate ? ` a ${fmtDate(a.endDate)}` : ''} · {ABSENCE_LABEL[a.type] ?? a.type}{partialSuffix(a)}{a.reason ? ` · ${a.reason}` : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  {a.attachmentName && (
                    <button onClick={() => openAbsenceAttachment(a.id)} className="flex items-center gap-1 text-xs text-orange-600 hover:text-orange-700 px-2 py-1 rounded-lg bg-orange-50">
                      <FileText size={12} /> Ver anexo
                    </button>
                  )}
                  {statusBadge(a.status)}
                  {/* atestado entra abonado sozinho: o gestor ainda pode recusar depois de ver o anexo */}
                  {a.status === 'APPROVED' && a.type === 'ATESTADO' && (
                    <button onClick={() => reviewItem('/api/absences', a.id, 'REJECTED')} className="text-xs text-red-600 hover:bg-red-200 px-2 py-1 rounded-lg bg-red-100 transition-colors">Recusar</button>
                  )}
                  {a.status === 'PENDING' && (
                    <>
                      <button onClick={() => reviewItem('/api/absences', a.id, 'APPROVED')} className="p-1 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 transition-colors"><Check size={13} /></button>
                      <button onClick={() => reviewItem('/api/absences', a.id, 'REJECTED')} className="p-1 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition-colors"><X size={13} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {absences.length === 0 && <p className="text-slate-500 text-sm text-center py-6">Nenhuma ausência registrada</p>}
          </div>
        </div>
      )}

      {/* ── FÉRIAS ── */}
      {!loading && tab === 'ferias' && (
        <div className="space-y-4">
          <form onSubmit={createVacation} className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Agendar Férias</p>
            <div>
              <label className={labelCls}>Funcionário</label>
              <select value={vacUserId} onChange={e => setVacUserId(e.target.value)} className={inputCls} required>
                <option value="">Selecionar...</option>
                {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Início</label><input type="date" value={vacStart} onChange={e => setVacStart(e.target.value)} className={inputCls} required /></div>
              <div><label className={labelCls}>Fim</label><input type="date" value={vacEnd} onChange={e => setVacEnd(e.target.value)} className={inputCls} required /></div>
            </div>
            <input type="text" placeholder="Observações (opcional)" value={vacNotes} onChange={e => setVacNotes(e.target.value)} className={inputCls} />
            <Button type="submit" size="sm">Agendar</Button>
          </form>
          <div className="space-y-2">
            {vacations.map((v: any) => (
              <div key={v.id} className="flex items-start justify-between gap-3 bg-slate-50 rounded-xl p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{v.user?.name}</p>
                  <p className="text-xs text-slate-500">{fmtDate(v.startDate)} → {fmtDate(v.endDate)}{v.notes ? ` · ${v.notes}` : ''}</p>
                  {v.status === 'PENDING' && <VacationRuleCheck vacationId={v.id} />}
                </div>
                <div className="flex items-center gap-2">
                  {statusBadge(v.status)}
                  {v.status === 'PENDING' && (
                    <>
                      <button onClick={() => reviewItem('/api/vacations', v.id, 'APPROVED')} className="p-1 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 transition-colors"><Check size={13} /></button>
                      <button onClick={() => reviewItem('/api/vacations', v.id, 'REJECTED')} className="p-1 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition-colors"><X size={13} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {vacations.length === 0 && <p className="text-slate-500 text-sm text-center py-6">Nenhuma férias agendada</p>}
          </div>
        </div>
      )}

      {/* ── FOLGAS ── */}
      {!loading && tab === 'folgas' && (
        <div className="space-y-4">
          <form onSubmit={createDayOff} className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Lançar Folga</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Funcionário</label>
                <select value={doffUserId} onChange={e => setDoffUserId(e.target.value)} className={inputCls} required>
                  <option value="">Selecionar...</option>
                  {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                </select>
              </div>
              <div><label className={labelCls}>Data</label><input type="date" value={doffDate} onChange={e => setDoffDate(e.target.value)} className={inputCls} required /></div>
            </div>
            <input type="text" placeholder="Motivo (opcional)" value={doffReason} onChange={e => setDoffReason(e.target.value)} className={inputCls} />
            {doffBalance && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs bg-white border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-slate-500">Saldo atual <b className={doffBalance.balanceHours >= 0 ? 'text-emerald-700' : 'text-red-600'}>{fmtHours(doffBalance.balanceHours)}</b></span>
                <span className="text-slate-500">Folga desconta <b className="text-slate-900">{fmtHours(-doffBalance.contractHours)}</b></span>
                <span className="text-slate-500">Saldo após a folga <b className={doffBalance.balanceHours - doffBalance.contractHours >= 0 ? 'text-emerald-700' : 'text-red-600'}>{fmtHours(doffBalance.balanceHours - doffBalance.contractHours)}</b></span>
              </div>
            )}
            <p className="text-xs text-slate-500">A folga lançada aqui já entra aprovada e desconta a jornada do dia do banco de horas.</p>
            <div className="flex items-center gap-3">
              <Button type="submit" size="sm" loading={doffSaving}>Lançar folga</Button>
              {doffMsg && <span className={`text-xs ${doffMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{doffMsg.text}</span>}
            </div>
          </form>
          <div className="space-y-2">
            {dayOffs.map((d: any) => (
              <div key={d.id} className="flex items-center justify-between bg-slate-50 rounded-xl p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{d.user?.name}</p>
                  <p className="text-xs text-slate-500">{fmtDate(d.date)}{d.reason ? ` · ${d.reason}` : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                  {statusBadge(d.status)}
                  {d.status === 'APPROVED' && (
                    <button onClick={() => cancelDayOff(d.id)} title="Cancelar folga e devolver as horas" className="p-1 rounded-lg bg-slate-200 text-slate-600 hover:bg-red-100 hover:text-red-600 transition-colors"><Trash2 size={13} /></button>
                  )}
                  {d.status === 'PENDING' && (
                    <>
                      <button onClick={() => reviewItem('/api/day-offs', d.id, 'APPROVED')} className="p-1 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 transition-colors"><Check size={13} /></button>
                      <button onClick={() => reviewItem('/api/day-offs', d.id, 'REJECTED')} className="p-1 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition-colors"><X size={13} /></button>
                    </>
                  )}
                </div>
              </div>
            ))}
            {dayOffs.length === 0 && <p className="text-slate-500 text-sm text-center py-6">Nenhuma folga registrada</p>}
          </div>
        </div>
      )}

      {/* ── AJUSTES DE PONTO ── */}
      {!loading && tab === 'ajustes' && (
        <div className="space-y-4">

          {/* Correção direta */}
          <div className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Wrench size={14} className="text-orange-600" /> Correção Direta de Ponto
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Funcionário</label>
                <select value={corrUserId} onChange={e => setCorrUserId(e.target.value)} className={inputCls}>
                  <option value="">Selecionar...</option>
                  {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Data</label>
                <input type="date" value={corrDate} onChange={e => setCorrDate(e.target.value)} className={inputCls} />
              </div>
            </div>
            <Button size="sm" onClick={loadCorrEntries} loading={corrLoading} disabled={!corrUserId}>
              <Search size={13} /> Buscar Pontos
            </Button>

            {corrEntries.length > 0 && (
              <div className="space-y-2 pt-1">
                {corrEntries.map((e: any) => (
                  <div key={e.id} className="flex items-center justify-between bg-slate-100 rounded-xl px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-medium text-slate-600 w-28">
                        {e.type === 'ENTRADA' ? 'Entrada' : e.type === 'SAIDA_ALMOCO' ? 'Saída Almoço' : e.type === 'RETORNO_ALMOCO' ? 'Retorno Almoço' : 'Saída'}
                      </span>
                      {editingId === e.id ? (
                        <input
                          type="time" value={editingTime}
                          onChange={ev => setEditingTime(ev.target.value)}
                          className="bg-slate-50 border border-orange-500 rounded-lg px-2 py-1 text-slate-900 text-sm focus:outline-none w-24"
                        />
                      ) : (
                        <span className="text-emerald-700 font-mono font-bold text-sm">{brtTime(e.timestamp)}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {editingId === e.id ? (
                        <>
                          <button onClick={() => saveEntryTime(e.id)}
                            className="p-1.5 rounded-lg bg-green-100 text-green-700 hover:bg-green-200 transition-colors">
                            <Check size={13} />
                          </button>
                          <button onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-lg bg-slate-200 text-slate-500 hover:text-slate-900 transition-colors">
                            <X size={13} />
                          </button>
                        </>
                      ) : (
                        <button onClick={() => { setEditingId(e.id); setEditingTime(brtTime(e.timestamp)) }}
                          className="p-1.5 rounded-lg bg-orange-100 text-orange-600 hover:bg-orange-200 transition-colors">
                          <Pencil size={13} />
                        </button>
                      )}
                      <button onClick={() => deleteEntryDirect(e.id)}
                        className="p-1.5 rounded-lg bg-red-100 text-red-600 hover:bg-red-200 transition-colors">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
                {corrEntries.length < 4 && (
                  <p className="text-xs text-slate-500 text-center pt-1">
                    Próximo ponto do funcionário: <span className="text-orange-600 font-medium">
                      {['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA'][corrEntries.length] ?? '—'}
                    </span>
                  </p>
                )}
              </div>
            )}
            {corrEntries.length === 0 && corrUserId && !corrLoading && (
              <p className="text-xs text-slate-500 text-center">Nenhum ponto encontrado para essa data</p>
            )}
          </div>

          <hr className="border-slate-200" />
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Solicitações dos Funcionários</p>

          <div className="flex gap-2 flex-wrap">
            {['PENDING', 'APPROVED', 'REJECTED'].map(s => (
              <button key={s} onClick={() => setAdjFilter(s)}
                className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  adjFilter === s ? 'bg-orange-600 text-black' : 'bg-slate-50 text-slate-500 hover:text-slate-900'
                }`}>
                {s === 'PENDING' ? 'Pendentes' : s === 'APPROVED' ? 'Aprovados' : 'Rejeitados'}
              </button>
            ))}
          </div>
          {adjustments.map((a: any) => (
            <div key={a.id} className="bg-slate-50 rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-900">{a.user?.name}</p>
                {statusBadge(a.status)}
              </div>
              <p className="text-xs text-slate-500">
                {fmtDate(a.date)} · {a.punchType} → {new Date(a.requestedTime).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="text-xs text-slate-600">{a.reason}</p>
              {a.status === 'PENDING' && (
                <div className="flex gap-2 pt-0.5">
                  <button onClick={() => reviewItem('/api/time-adjustments', a.id, 'APPROVED')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-100 text-green-700 text-xs hover:bg-green-200 transition-colors">
                    <Check size={12} /> Aprovar
                  </button>
                  <button onClick={() => reviewItem('/api/time-adjustments', a.id, 'REJECTED')}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 text-red-600 text-xs hover:bg-red-200 transition-colors">
                    <X size={12} /> Rejeitar
                  </button>
                </div>
              )}
              {a.reviewNote && <p className="text-xs text-slate-500 italic">{a.reviewNote}</p>}
            </div>
          ))}
          {adjustments.length === 0 && <p className="text-slate-500 text-sm text-center py-6">Nenhuma solicitação</p>}
        </div>
      )}

      {/* ── BANCO DE HORAS ── */}
      {tab === 'feriados' && <HolidaysPanel />}
      {tab === 'assinaturas' && <SignaturesPanel />}

      {!loading && tab === 'banco' && (
        <div className="space-y-4">
          <div className="flex gap-3 items-end flex-wrap">
            <div>
              <label className={labelCls}>De</label>
              <input type="date" value={bankFrom} onChange={e => setBankFrom(e.target.value)} className={inputCls + ' w-36'} />
            </div>
            <div>
              <label className={labelCls}>Até</label>
              <input type="date" value={bankTo} onChange={e => setBankTo(e.target.value)} className={inputCls + ' w-36'} />
            </div>
            <Button size="sm" onClick={loadTab}>Atualizar</Button>
          </div>

          <form onSubmit={createBankAdjustment} className="bg-slate-50 rounded-xl p-4 space-y-3">
            <p className="text-sm font-semibold text-slate-900">Lançar Ajuste Manual</p>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>Funcionário</label>
                <select value={bankAdjUserId} onChange={e => setBankAdjUserId(e.target.value)} className={inputCls} required>
                  <option value="">Selecionar...</option>
                  {employees.map(emp => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Horas (+/-)</label>
                <input type="number" step="0.5" placeholder="ex: -2 ou 3.5" value={bankAdjHours}
                  onChange={e => setBankAdjHours(e.target.value)} className={inputCls} required />
              </div>
              <div>
                <label className={labelCls}>Data</label>
                <input type="date" value={bankAdjDate} onChange={e => setBankAdjDate(e.target.value)} className={inputCls} required />
              </div>
            </div>
            <input type="text" placeholder="Motivo do ajuste" value={bankAdjReason}
              onChange={e => setBankAdjReason(e.target.value)} className={inputCls} required minLength={5} />
            <Button type="submit" size="sm" loading={bankAdjLoading}>Lançar Ajuste</Button>
          </form>

          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
            <Clock size={13} /> Saldo do Banco de Horas
          </p>
          <HourBankList data={hourBank} />
        </div>
      )}
    </div>
  )
}
