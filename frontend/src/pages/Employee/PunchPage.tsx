import { useState, useEffect, useRef, useCallback } from 'react'
import {
  Zap, LogOut, Clock, CheckCircle2, Navigation,
  Camera, Car, AlertCircle, ChevronRight, RefreshCw, X,
  ChevronDown, FileText, Download, Sliders, TrendingUp, Paperclip, Moon
} from 'lucide-react'
import { api, photoUrl } from '../../services/api'
import { partialSuffix } from '../../utils/absence'
import { useAuthStore } from '../../stores/auth.store'
import { useSocket } from '../../hooks/useSocket'
import { useGPS } from '../../hooks/useGPS'
import { useCamera } from '../../hooks/useCamera'
import SignaturesSection from './SignaturesSection'
import MyVacationSection from './MyVacationSection'
import PendenciesSection from './PendenciesSection'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'

type PunchType = 'ENTRADA' | 'SAIDA_ALMOCO' | 'RETORNO_ALMOCO' | 'SAIDA'
type Step = 'idle' | 'selfie' | 'odo-form' | 'odo-camera' | 'odo-review'
type OdoPhase = 'entrada' | 'saida_almoco' | 'retorno_almoco' | 'saida'

const PUNCH_TO_ODO_PHASE: Record<PunchType, OdoPhase> = {
  ENTRADA:        'entrada',
  SAIDA_ALMOCO:   'saida_almoco',
  RETORNO_ALMOCO: 'retorno_almoco',
  SAIDA:          'saida',
}

const ODO_PHASE_LABEL: Record<OdoPhase, { title: string; kmLabel: string; short: string }> = {
  entrada:        { title: 'entrada',           kmLabel: 'no início do dia',     short: 'Entrada' },
  saida_almoco:   { title: 'saída pro almoço',  kmLabel: 'na saída pro almoço',  short: 'Saída Almoço' },
  retorno_almoco: { title: 'volta do almoço',   kmLabel: 'na volta do almoço',   short: 'Retorno Almoço' },
  saida:          { title: 'saída',             kmLabel: 'no fim do dia',        short: 'Saída' },
}

const ODO_WORKDAY_FIELD: Record<OdoPhase, { km: string; photo: string }> = {
  entrada:        { km: 'odometerKmEntrada',       photo: 'odometerPhotoUrlEntrada' },
  saida_almoco:   { km: 'odometerKmSaidaAlmoco',    photo: 'odometerPhotoUrlSaidaAlmoco' },
  retorno_almoco: { km: 'odometerKmRetornoAlmoco',  photo: 'odometerPhotoUrlRetornoAlmoco' },
  saida:          { km: 'odometerKm',               photo: 'odometerPhotoUrl' },
}

const PUNCH_CONFIG: Record<PunchType, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  ENTRADA:        { label: 'Registrar Entrada',  color: 'text-emerald-700', bg: 'bg-emerald-600',  icon: <CheckCircle2 size={22} /> },
  SAIDA_ALMOCO:   { label: 'Saída para Almoço',  color: 'text-orange-600',   bg: 'bg-orange-600',    icon: <Clock size={22} /> },
  RETORNO_ALMOCO: { label: 'Retorno do Almoço',  color: 'text-blue-600',    bg: 'bg-blue-600',     icon: <RefreshCw size={22} /> },
  SAIDA:          { label: 'Registrar Saída',    color: 'text-rose-400',    bg: 'bg-rose-500',     icon: <LogOut size={22} /> },
}

const PUNCH_BADGE: Record<PunchType, { label: string; variant: 'success' | 'warning' | 'info' | 'danger' }> = {
  ENTRADA:        { label: 'Entrada',        variant: 'success' },
  SAIDA_ALMOCO:   { label: 'Saída Almoço',   variant: 'warning' },
  RETORNO_ALMOCO: { label: 'Retorno Almoço', variant: 'info' },
  SAIDA:          { label: 'Saída',          variant: 'danger' },
}

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

function useRealtimeClock() {
  const [time, setTime] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return time
}


function restWhen(iso: string, now: number) {
  const d = new Date(iso)
  const key = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'America/Recife' })
  const today = new Date(now)
  const tomorrow = new Date(now + 86400000)
  const hm = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Recife', hour: '2-digit', minute: '2-digit' })
  if (key(d) === key(today)) return `hoje às ${hm}`
  if (key(d) === key(tomorrow)) return `amanhã às ${hm}`
  return `${d.toLocaleDateString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit' })} às ${hm}`
}

function RestCard({ rest, now, locked }: { rest: { lastExit: string; earliestReturn: string }; now: number; locked?: boolean }) {
  const left = Math.max(0, Math.ceil((new Date(rest.earliestReturn).getTime() - now) / 60000))
  const leftTxt = left >= 60 ? `${Math.floor(left / 60)}h${String(left % 60).padStart(2, '0')}` : `${left} min`
  const exit = new Date(rest.lastExit).toLocaleTimeString('pt-BR', { timeZone: 'America/Recife', hour: '2-digit', minute: '2-digit' })
  return (
    <div className={`w-full rounded-2xl border px-4 py-4 ${locked ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'}`}>
      <div className="flex items-start gap-3">
        <Moon size={22} className={locked ? 'text-amber-600 shrink-0 mt-0.5' : 'text-slate-500 shrink-0 mt-0.5'} />
        <div className="min-w-0">
          <p className={`font-semibold ${locked ? 'text-amber-800' : 'text-slate-700'}`}>
            {locked ? 'Descanso entre jornadas' : 'Próxima entrada'}
          </p>
          <p className="text-sm text-slate-700 mt-0.5">
            Entrada liberada a partir de <b>{restWhen(rest.earliestReturn, now)}</b>
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Saída às {exit} + 11h de descanso mínimo (CLT){locked ? ` · faltam ${leftTxt}` : ''}
          </p>
        </div>
      </div>
    </div>
  )
}

const EMPTY_ABSENCE = {
  type: 'ATESTADO' as 'ATESTADO' | 'FALTA', duration: 'DIA' as 'DIA' | 'MEIO' | 'HORARIO', half: 'MANHA' as 'MANHA' | 'TARDE',
  date: '', endDate: '', startTime: '', endTime: '', reason: '',
}

export default function PunchPage() {
  const { user, logout } = useAuthStore()
  const now = useRealtimeClock()

  const [nextPunch, setNextPunch] = useState<PunchType | null>(null)
  // descanso entre jornadas (11h): até quando a Entrada fica bloqueada
  const [rest, setRest] = useState<{ lastExit: string; earliestReturn: string } | null>(null)
  const [nowTick, setNowTick] = useState(Date.now())
  const [entries, setEntries] = useState<any[]>([])
  const [workDay, setWorkDay] = useState<any>(null)
  const [step, setStep] = useState<Step>('idle')
  const [loading, setLoading] = useState(false)
  const [dataLoading, setDataLoading] = useState(true)
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)

  const [meusDadosOpen, setMeusDadosOpen] = useState(false)
  const [payslips, setPayslips] = useState<any[]>([])
  const [hourBank, setHourBank] = useState<any>(null)
  const [hourBankEntries, setHourBankEntries] = useState<any[]>([])
  const [hrLoading, setHrLoading] = useState(false)
  const [adjustForm, setAdjustForm] = useState({ date: '', punchType: 'ENTRADA', requestedTime: '', reason: '' })
  const [adjustLoading, setAdjustLoading] = useState(false)
  const [myAbsences, setMyAbsences] = useState<any[]>([])
  const [atestadoForm, setAtestadoForm] = useState(EMPTY_ABSENCE)
  const [atestadoFile, setAtestadoFile] = useState<File | null>(null)
  const [atestadoLoading, setAtestadoLoading] = useState(false)
  const atestadoInputRef = useRef<HTMLInputElement>(null)
  const absenceSectionRef = useRef<HTMLDivElement>(null)
  const [pendKey, setPendKey] = useState(0) // recarrega as pendências depois de cada envio

  // odômetro
  const [odoKm, setOdoKm] = useState('')
  const [odoPhotoBlob, setOdoPhotoBlob] = useState<Blob | null>(null)
  const [odoLoading, setOdoLoading] = useState(false)
  const [pendingOdoBlob, setPendingOdoBlob] = useState<Blob | null>(null)
  const [pendingOdoUrl, setPendingOdoUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!pendingOdoBlob) { setPendingOdoUrl(null); return }
    const url = URL.createObjectURL(pendingOdoBlob)
    setPendingOdoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [pendingOdoBlob])

  const selfie = useCamera('user')
  const odo = useCamera('environment')

  const hasEntrada = entries.some((e: any) => e.type === 'ENTRADA')
  const hasSaida   = entries.some((e: any) => e.type === 'SAIDA')
  const isWorking  = hasEntrada && !hasSaida
  const restActive = !!rest && new Date(rest.earliestReturn).getTime() > nowTick
  const restLocked = restActive && nextPunch === 'ENTRADA'

  // atualiza a contagem e libera o botão sozinho quando completar 11h
  useEffect(() => {
    if (!rest) return
    const t = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(t)
  }, [rest])
  useSocket(user?.role)
  useGPS(isWorking)

  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg })
    setTimeout(() => setToast(null), 3500)
  }

  const loadData = useCallback(async () => {
    try {
      const [nextRes, entriesRes, wdRes] = await Promise.all([
        api.get('/api/time-entries/next'),
        api.get('/api/time-entries/today'),
        api.get('/api/work-days/my'),
      ])
      setNextPunch(nextRes.data.next)
      setRest(nextRes.data.rest ?? null)
      setEntries(entriesRes.data)
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Recife' })
      const wd = wdRes.data.find((d: any) => d.date.slice(0, 10) === today) ?? null
      setWorkDay(wd)
      if (wd?.odometerKm != null) setOdoKm(String(wd.odometerKm))
    } catch {
      showToast('error', 'Erro ao carregar dados')
    } finally {
      setDataLoading(false)
    }
  }, [])

  useEffect(() => { loadData() }, [loadData])

  const loadHRData = useCallback(async () => {
    setHrLoading(true)
    try {
      const [payslipsRes, hourBankRes, hourBankEntriesRes, absencesRes] = await Promise.all([
        api.get('/api/payslips/my'),
        api.get('/api/hour-bank/my'),
        api.get('/api/hour-bank/my/entries'),
        api.get('/api/absences/my'),
      ])
      setPayslips(payslipsRes.data)
      setHourBank(hourBankRes.data)
      setHourBankEntries(hourBankEntriesRes.data)
      setMyAbsences(absencesRes.data)
    } catch {
      // silent — toast only if user explicitly retries
    } finally {
      setHrLoading(false)
    }
  }, [])

  const [odoPhase, setOdoPhase] = useState<OdoPhase>('saida')
  const isPrePunchOdo = useRef(false)

  // ── SELFIE FLOW ── odômetro é obrigatório antes da selfie, nos 4 tipos de ponto
  const handlePunchClick = async () => {
    isPrePunchOdo.current = true
    setOdoPhase(PUNCH_TO_ODO_PHASE[nextPunch!])
    setOdoKm(''); setOdoPhotoBlob(null)
    setStep('odo-form')
  }

  const continueToSelfie = async () => {
    if (!odoKm || isNaN(Number(odoKm)) || Number(odoKm) < 0) {
      showToast('error', 'Informe os km rodados hoje')
      return
    }
    setStep('selfie')
    await selfie.start()
  }

  const captureAndPunch = async () => {
    setLoading(true)
    try {
      const blob = await selfie.capture()
      if (!blob) {
        showToast('error', 'Não foi possível capturar a selfie. Tente novamente.')
        return
      }
      selfie.stop()

      const pos = await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 8000 })
      ).catch(() => null)

      if (!pos) {
        showToast('error', 'Não foi possível obter localização. Verifique se o GPS está ativo.')
        setStep('idle')
        return
      }

      const form = new FormData()
      form.append('type', nextPunch!)
      form.append('latitude',  String(pos.coords.latitude))
      form.append('longitude', String(pos.coords.longitude))
      form.append('accuracy',  String(pos.coords.accuracy))
      form.append('photo', blob, 'selfie.jpg')

      await api.post('/api/time-entries', form)

      let odoFailed = false
      if (isPrePunchOdo.current && odoKm) {
        const odoForm = new FormData()
        odoForm.append('odometerKm', odoKm)
        odoForm.append('phase', odoPhase)
        if (odoPhotoBlob) odoForm.append('odometerPhoto', odoPhotoBlob, 'odometer.jpg')
        await api.patch('/api/work-days/today/odometer', odoForm).catch(() => { odoFailed = true })
      }

      isPrePunchOdo.current = false
      await loadData()
      if (odoFailed) showToast('error', `${PUNCH_CONFIG[nextPunch!]?.label} registrado, mas o km não foi salvo. Lance o km de novo.`)
      else showToast('success', `${PUNCH_CONFIG[nextPunch!]?.label} registrado!`)
      setStep('idle')
    } catch (e: any) {
      selfie.stop()
      const msg = e.response?.data?.error || e.response?.data?.message
      showToast('error', msg || (e.response ? 'Erro ao registrar ponto' : 'Sem conexão. Verifique a internet e tente novamente.'))
      setStep('idle')
      loadData() // se o ponto chegou a ser gravado, a tela reflete
    } finally {
      setLoading(false)
    }
  }

  // ── ODÔMETRO FLOW ──
  const openOdoCamera = async () => {
    setStep('odo-camera')
    await odo.start()
  }

  const captureOdoPhoto = async () => {
    const blob = await odo.capture()
    odo.stop()
    setPendingOdoBlob(blob)
    setStep('odo-review')
  }

  const retakeOdoPhoto = async () => {
    setPendingOdoBlob(null)
    setStep('odo-camera')
    await odo.start()
  }

  const confirmOdoPhoto = () => {
    setOdoPhotoBlob(pendingOdoBlob)
    setPendingOdoBlob(null)
    setStep('odo-form')
  }

  const submitOdometer = async () => {
    if (!odoKm || isNaN(Number(odoKm)) || Number(odoKm) < 0) {
      showToast('error', 'Informe os km rodados hoje')
      return
    }
    setOdoLoading(true)
    try {
      const form = new FormData()
      form.append('odometerKm', odoKm)
      form.append('phase', odoPhase)
      if (odoPhotoBlob) form.append('odometerPhoto', odoPhotoBlob, 'odometer.jpg')
      await api.patch('/api/work-days/today/odometer', form)
      showToast('success', 'Quilometragem registrada com sucesso!')
      setStep('idle')
      await loadData()
    } catch (e: any) {
      showToast('error', e.response?.data?.error || e.response?.data?.message || 'Erro ao salvar quilometragem')
    } finally {
      setOdoLoading(false)
    }
  }

  const cancelFlow = () => {
    selfie.stop()
    odo.stop()
    setPendingOdoBlob(null)
    setStep('idle')
  }

  const downloadPayslip = async (id: string, fileName: string) => {
    try {
      const res = await api.get(`/api/payslips/${id}/file`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName || `holerite-${id}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      showToast('error', 'Erro ao baixar holerite')
    }
  }

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (adjustForm.reason.length < 10) {
      showToast('error', 'Motivo deve ter pelo menos 10 caracteres')
      return
    }
    setAdjustLoading(true)
    try {
      await api.post('/api/time-adjustments', {
        date: adjustForm.date,
        punchType: adjustForm.punchType,
        requestedTime: adjustForm.requestedTime,
        reason: adjustForm.reason,
      })
      showToast('success', 'Solicitação de ajuste enviada!')
      setAdjustForm({ date: '', punchType: 'ENTRADA', requestedTime: '', reason: '' })
      setPendKey(k => k + 1)
    } catch (err: any) {
      showToast('error', err.response?.data?.error || 'Erro ao enviar solicitação')
    } finally {
      setAdjustLoading(false)
    }
  }

  const reportAbsence = async (date: string) => {
    setAtestadoForm({ ...EMPTY_ABSENCE, type: 'FALTA', date, endDate: date })
    setMeusDadosOpen(true)
    await loadHRData()
    requestAnimationFrame(() => absenceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  const submitAtestado = async (e: React.FormEvent) => {
    e.preventDefault()
    const { type, duration } = atestadoForm
    const isFalta = type === 'FALTA'
    if (duration === 'HORARIO' && atestadoForm.endTime <= atestadoForm.startTime) {
      showToast('error', 'A hora final precisa ser depois da hora de início')
      return
    }
    if (duration === 'DIA' && atestadoForm.endDate && atestadoForm.endDate < atestadoForm.date) {
      showToast('error', 'A data final não pode ser antes da inicial')
      return
    }
    if (isFalta && !atestadoForm.reason.trim()) {
      showToast('error', 'Informe o motivo da falta')
      return
    }
    if (!isFalta && !atestadoFile) {
      showToast('error', 'Anexe a foto ou o PDF do atestado')
      return
    }
    if (atestadoFile && atestadoFile.size > 10 * 1024 * 1024) {
      showToast('error', 'Arquivo muito grande (máximo 10 MB)')
      return
    }
    setAtestadoLoading(true)
    try {
      const fd = new FormData()
      fd.append('date', atestadoForm.date)
      if (duration === 'DIA' && atestadoForm.endDate && atestadoForm.endDate !== atestadoForm.date) fd.append('endDate', atestadoForm.endDate)
      if (duration === 'MEIO') fd.append('partial', atestadoForm.half)
      if (duration === 'HORARIO') { fd.append('partial', 'HORARIO'); fd.append('startTime', atestadoForm.startTime); fd.append('endTime', atestadoForm.endTime) }
      fd.append('type', type)
      if (atestadoForm.reason) fd.append('reason', atestadoForm.reason.trim())
      if (atestadoFile) fd.append('attachment', atestadoFile)
      const { data: saved } = await api.post('/api/absences', fd)
      showToast('success', saved.status === 'APPROVED' ? 'Atestado enviado e abonado!' : `${isFalta ? 'Falta enviada' : 'Atestado enviado'}! Aguarde a análise do gestor.`)
      setAtestadoForm(EMPTY_ABSENCE)
      setAtestadoFile(null)
      if (atestadoInputRef.current) atestadoInputRef.current.value = ''
      const r = await api.get('/api/absences/my')
      setMyAbsences(r.data)
      setPendKey(k => k + 1)
    } catch (err: any) {
      showToast('error', err.response?.data?.error || 'Não foi possível enviar')
    } finally {
      setAtestadoLoading(false)
    }
  }

  const fmt = (ts: string) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const fmtDate = (d: string) => new Date(d).toLocaleDateString('pt-BR')
  const hourBankEntryLabel = (type: string) =>
    type === 'DAYOFF_DEBIT' ? 'Folga aprovada'
    : type === 'MANUAL_CREDIT' ? 'Ajuste (crédito)'
    : type === 'MANUAL_DEBIT' ? 'Ajuste (débito)'
    : type

  if (dataLoading) return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center">
      <div className="flex flex-col items-center gap-3 text-slate-500">
        <Spinner size="lg" className="text-orange-600" />
        <p className="text-sm">Carregando...</p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-8">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between backdrop-blur-sm sticky top-0 z-20">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-orange-600 rounded-lg flex items-center justify-center">
            <Zap size={18} className="text-white fill-white" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900 leading-none">{user?.name}</p>
            <p className="text-xs text-slate-500 mt-0.5">{user?.unit}</p>
          </div>
        </div>
        <button onClick={logout} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-red-600 transition-colors px-2 py-1.5 rounded-lg hover:bg-red-50">
          <LogOut size={14} />
          Sair
        </button>
      </header>

      <div className="max-w-md mx-auto px-4 pt-6 space-y-4">
        {/* Relógio */}
        <div className="text-center py-2">
          <p className="text-5xl font-bold text-slate-900 tabular-nums tracking-tight">
            {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </p>
          <p className="text-slate-500 text-sm mt-2 capitalize">
            {now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>

        {/* Toast */}
        {toast && (
          <div role="status" className={`sticky top-16 z-10 flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium border ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-red-50 border-red-200 text-red-600'
          }`}>
            {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            {toast.msg}
          </div>
        )}

        {/* Botão Principal de Ponto */}
        {restLocked ? (
          <RestCard rest={rest!} now={nowTick} locked />
        ) : nextPunch ? (
          <button
            onClick={handlePunchClick}
            className={`w-full py-5 rounded-2xl text-slate-900 font-bold text-lg flex items-center justify-center gap-3 transition-all active:scale-[0.98] shadow-lg ${PUNCH_CONFIG[nextPunch].bg} hover:opacity-90`}
          >
            {PUNCH_CONFIG[nextPunch].icon}
            {PUNCH_CONFIG[nextPunch].label}
            <ChevronRight size={20} className="ml-auto opacity-70" />
          </button>
        ) : (
          <div className="w-full py-5 rounded-2xl bg-slate-50 border border-slate-300 flex items-center justify-center gap-3 text-slate-500">
            <CheckCircle2 size={22} className="text-emerald-700" />
            <span className="font-semibold">Expediente encerrado</span>
          </div>
        )}
        {!restLocked && restActive && !nextPunch && <RestCard rest={rest!} now={nowTick} />}

        <PendenciesSection refreshKey={pendKey} onReportAbsence={reportAbsence} notify={showToast} />

        {/* GPS ativo */}
        {isWorking && (
          <div className="flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
            <Navigation size={18} className="text-blue-600 animate-pulse shrink-0" />
            <div>
              <p className="text-blue-700 text-xs font-semibold">Rastreamento GPS ativo</p>
              <p className="text-blue-600/70 text-xs">Mantenha o app aberto durante o trabalho</p>
            </div>
          </div>
        )}

        {/* Métricas do dia */}
        {workDay && entries.length > 0 && (
          <Card className="p-4 text-center">
            <Clock size={16} className="text-emerald-700 mx-auto mb-1" />
            <p className="text-xl font-bold text-emerald-700">
              {Math.floor(workDay.totalMinutes / 60)}h{String(workDay.totalMinutes % 60).padStart(2, '0')}m
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Tempo trabalhado</p>
          </Card>
        )}

        {/* Card odômetro */}
        {entries.length > 0 && (
          <Card className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Car size={16} className="text-orange-600" />
              <span className="text-sm font-semibold text-slate-700">Quilometragem do dia</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {(['entrada', 'saida_almoco', 'retorno_almoco', 'saida'] as const).map(phase => {
                const field = ODO_WORKDAY_FIELD[phase]
                const km = workDay?.[field.km]
                const photo = workDay?.[field.photo]
                return (
                  <div key={phase}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs text-slate-500 uppercase tracking-wide">{ODO_PHASE_LABEL[phase].short}</span>
                      {km != null && <Badge variant="success"><CheckCircle2 size={10} /></Badge>}
                    </div>
                    {km != null ? (
                      <>
                        <div className="bg-slate-50 rounded-xl p-3 text-center mb-2">
                          <p className="text-purple-400 font-bold text-xl">{Number(km).toFixed(0)} km</p>
                        </div>
                        {photo && (
                          <img src={photoUrl(photo)} alt={`Odômetro ${ODO_PHASE_LABEL[phase].short}`} className="w-full rounded-xl object-cover max-h-20 mb-2" />
                        )}
                        <button
                          onClick={() => { setOdoPhase(phase); isPrePunchOdo.current = false; setOdoKm(String(km)); setOdoPhotoBlob(null); setStep('odo-form') }}
                          className="w-full py-2 text-xs text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-200 rounded-lg transition-colors"
                        >
                          Atualizar
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => { setOdoPhase(phase); isPrePunchOdo.current = false; setOdoKm(''); setOdoPhotoBlob(null); setStep('odo-form') }}
                        className="w-full py-4 bg-slate-50 hover:bg-slate-200 border border-slate-300 border-dashed rounded-xl text-slate-500 hover:text-slate-900 transition-colors text-xs flex flex-col items-center justify-center gap-1"
                      >
                        <Camera size={14} /> Registrar
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            {workDay?.odometerKmEntrada != null && workDay?.odometerKm != null && (
              <div className="mt-3 bg-slate-50 rounded-xl px-4 py-3 flex items-center justify-between">
                <span className="text-xs text-slate-500 uppercase tracking-wide">Km rodados no dia</span>
                <span className="text-orange-600 font-bold text-lg">
                  {Math.max(0, Number(workDay.odometerKm) - Number(workDay.odometerKmEntrada)).toFixed(0)} km
                </span>
              </div>
            )}
          </Card>
        )}

        {/* Histórico do dia */}
        <Card className="p-4">
          <h3 className="text-sm font-semibold text-slate-600 mb-3 flex items-center gap-2">
            <Clock size={15} className="text-slate-500" /> Pontos de hoje
          </h3>
          {entries.length === 0 ? (
            <p className="text-slate-600 text-sm text-center py-3">Nenhum ponto registrado</p>
          ) : (
            <div className="space-y-2.5">
              {entries.map((e: any) => (
                <div key={e.id} className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Badge variant={PUNCH_BADGE[e.type as PunchType]?.variant ?? 'default'}>
                      {PUNCH_BADGE[e.type as PunchType]?.label ?? e.type}
                    </Badge>
                    {e.photoUrl && <span className="text-xs text-slate-600 flex items-center gap-1"><Camera size={11} /> foto</span>}
                  </div>
                  <span className="text-emerald-700 font-mono font-bold text-sm tabular-nums">{fmt(e.timestamp)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Meus Dados */}
        <Card className="p-4">
          <button
            onClick={() => { const opening = !meusDadosOpen; setMeusDadosOpen(opening); if (opening) loadHRData() }}
            className="w-full flex items-center justify-between"
          >
            <span className="text-sm font-semibold text-slate-600 flex items-center gap-2">
              <FileText size={15} className="text-orange-600" /> Meus Dados
            </span>
            <ChevronDown size={16} className={`text-slate-500 transition-transform duration-200 ${meusDadosOpen ? 'rotate-180' : ''}`} />
          </button>

          {meusDadosOpen && (
            <div className="mt-4 space-y-5">
              {hrLoading ? (
                <div className="flex justify-center py-4">
                  <Spinner size="lg" className="text-orange-600" />
                </div>
              ) : (
                <>
                  {/* Banco de Horas */}
                  {hourBank && (
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                        <TrendingUp size={13} /> Banco de Horas (acumulado)
                      </p>
                      <div className="bg-slate-50 rounded-xl px-4 py-3 flex items-center justify-between">
                        <div>
                          <p className="text-xs text-slate-500">Trabalhado</p>
                          <p className="text-slate-900 font-bold text-sm">{hourBank.totalWorkedHours}h</p>
                        </div>
                        <div className="text-center">
                          <p className="text-xs text-slate-500">Esperado</p>
                          <p className="text-slate-900 font-bold text-sm">{hourBank.totalExpectedHours}h</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-slate-500">Saldo</p>
                          <p className={`text-xl font-bold ${hourBank.balanceHours >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                            {hourBank.balanceLabel}
                          </p>
                        </div>
                      </div>
                      {hourBank.expiringMinutes > 0 && (
                        <p className="text-xs text-orange-600 mt-2">
                          ⚠ {hourBank.expiringHours}h do seu saldo estão há mais de {hourBank.windowMonths} meses sem compensar
                        </p>
                      )}
                      {hourBankEntries.length > 0 && (
                        <div className="mt-3 space-y-1.5">
                          <p className="text-xs text-slate-500">Extrato</p>
                          {hourBankEntries.slice(0, 10).map((entry: any) => (
                            <div key={entry.id} className="flex items-center justify-between bg-slate-100 rounded-lg px-3 py-2">
                              <div>
                                <p className="text-xs text-slate-600">{hourBankEntryLabel(entry.type)}</p>
                                <p className="text-xs text-slate-500">{fmtDate(entry.date)}{entry.reason ? ` · ${entry.reason}` : ''}</p>
                              </div>
                              <span className={`text-xs font-bold ${entry.minutes >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                                {entry.minutes >= 0 ? '+' : ''}{(entry.minutes / 60).toFixed(1)}h
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Holerites */}
                  <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
                      <FileText size={13} /> Holerites
                    </p>
                    {payslips.length === 0 ? (
                      <p className="text-slate-600 text-sm text-center py-2">Nenhum holerite disponível</p>
                    ) : (
                      <div className="space-y-2">
                        {payslips.map((p: any) => (
                          <div key={p.id} className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3">
                            <span className="text-sm text-slate-600">{MONTHS[p.month - 1]} / {p.year}</span>
                            <button
                              onClick={() => downloadPayslip(p.id, p.fileName)}
                              className="flex items-center gap-1.5 text-xs text-orange-600 hover:text-orange-600 transition-colors"
                            >
                              <Download size={13} /> Baixar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Atestado */}
                  <div ref={absenceSectionRef}>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3 flex items-center gap-1.5">
                      <Paperclip size={13} /> Falta ou Atestado
                    </p>
                    <form onSubmit={submitAtestado} className="space-y-3">
                      <div>
                        <span className="text-xs text-slate-500 block mb-1.5">Tipo</span>
                        <div className="flex gap-1 rounded-xl bg-slate-200 p-1" role="group" aria-label="Tipo">
                          {([['ATESTADO', 'Atestado'], ['FALTA', 'Falta']] as const).map(([id, label]) => (
                            <button key={id} type="button" aria-pressed={atestadoForm.type === id} onClick={() => setAtestadoForm(f => ({ ...f, type: id }))}
                              className={`flex-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${atestadoForm.type === id ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600'}`}>{label}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block mb-1.5">Duração</span>
                        <div className="flex gap-1 rounded-xl bg-slate-200 p-1" role="group" aria-label="Duração">
                          {([['DIA', 'Dia inteiro'], ['MEIO', 'Meio expediente'], ['HORARIO', 'Por horário']] as const).map(([id, label]) => (
                            <button key={id} type="button" aria-pressed={atestadoForm.duration === id} onClick={() => setAtestadoForm(f => ({ ...f, duration: id }))}
                              className={`flex-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${atestadoForm.duration === id ? 'bg-white text-orange-700 shadow-sm' : 'text-slate-600'}`}>{label}</button>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className={atestadoForm.duration === 'HORARIO' ? 'col-span-2' : ''}>
                          <label htmlFor="aus-date" className="text-xs text-slate-500 block mb-1.5">{atestadoForm.duration === 'DIA' ? 'Primeiro dia' : 'Data'} *</label>
                          <input
                            id="aus-date" type="date" required
                            value={atestadoForm.date}
                            onChange={e => { const v = e.target.value; setAtestadoForm(f => ({ ...f, date: v, endDate: !f.endDate || f.endDate < v ? v : f.endDate })) }}
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors"
                          />
                        </div>
                        {atestadoForm.duration === 'DIA' && (
                          <div>
                            <label htmlFor="aus-end" className="text-xs text-slate-500 block mb-1.5">Último dia</label>
                            <input
                              id="aus-end" type="date"
                              value={atestadoForm.endDate} min={atestadoForm.date || undefined}
                              onChange={e => setAtestadoForm(f => ({ ...f, endDate: e.target.value }))}
                              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors"
                            />
                          </div>
                        )}
                        {atestadoForm.duration === 'MEIO' && (
                          <div>
                            <label htmlFor="aus-half" className="text-xs text-slate-500 block mb-1.5">Período ausente *</label>
                            <select id="aus-half" value={atestadoForm.half} onChange={e => setAtestadoForm(f => ({ ...f, half: e.target.value as 'MANHA' | 'TARDE' }))} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors">
                              <option value="MANHA">Manhã</option>
                              <option value="TARDE">Tarde</option>
                            </select>
                          </div>
                        )}
                        {atestadoForm.duration === 'HORARIO' && (
                          <>
                            <div>
                              <label htmlFor="aus-startTime" className="text-xs text-slate-500 block mb-1.5">Hora de início *</label>
                              <input id="aus-startTime" type="time" required value={atestadoForm.startTime} onChange={e => setAtestadoForm(f => ({ ...f, startTime: e.target.value }))} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors" />
                            </div>
                            <div>
                              <label htmlFor="aus-endTime" className="text-xs text-slate-500 block mb-1.5">Hora final *</label>
                              <input id="aus-endTime" type="time" required value={atestadoForm.endTime} onChange={e => setAtestadoForm(f => ({ ...f, endTime: e.target.value }))} className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors" />
                            </div>
                          </>
                        )}
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 block mb-1.5">Foto ou PDF {atestadoForm.type === 'FALTA' ? <span className="text-slate-600">(opcional)</span> : 'do atestado *'}</label>
                        <input
                          ref={atestadoInputRef}
                          type="file" required={atestadoForm.type !== 'FALTA'}
                          accept="image/*,application/pdf"
                          onChange={e => setAtestadoFile(e.target.files?.[0] ?? null)}
                          className="w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-orange-50 file:px-3 file:py-2 file:text-orange-700 file:font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 block mb-1.5">{atestadoForm.type === 'FALTA' ? 'Motivo *' : <>Observação <span className="text-slate-600">(opcional)</span></>}</label>
                        <input
                          type="text" required={atestadoForm.type === 'FALTA'}
                          value={atestadoForm.reason}
                          onChange={e => setAtestadoForm(f => ({ ...f, reason: e.target.value }))}
                          placeholder={atestadoForm.type === 'FALTA' ? 'Ex.: resolver documento no banco' : 'Ex.: consulta médica, 1 dia de repouso'}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors placeholder-slate-400"
                        />
                      </div>
                      <Button type="submit" fullWidth loading={atestadoLoading} size="sm">
                        <Paperclip size={14} /> Enviar {atestadoForm.type === 'FALTA' ? 'Falta' : 'Atestado'}
                      </Button>
                    </form>
                    {myAbsences.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        <p className="text-xs text-slate-500">Enviados</p>
                        {myAbsences.slice(0, 10).map((a: any) => (
                          <div key={a.id} className="flex items-center justify-between bg-slate-100 rounded-lg px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-xs text-slate-600">
                                {a.type === 'ATESTADO' ? 'Atestado' : a.type === 'FALTA' ? 'Falta' : 'Abonada'} · {new Date(a.date).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}{a.endDate ? ` a ${new Date(a.endDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}` : ''}{partialSuffix(a)}
                              </p>
                              {a.reviewNote && <p className="text-xs text-slate-500 truncate">Gestor: {a.reviewNote}</p>}
                            </div>
                            {a.status === 'APPROVED' ? <Badge variant="success">{a.type === 'ATESTADO' ? 'Abonado' : 'Aprovado'}</Badge>
                              : a.status === 'REJECTED' ? <Badge variant="danger">Recusado</Badge>
                              : <Badge variant="warning">Em análise</Badge>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Ajuste de Ponto */}
                  <div>
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3 flex items-center gap-1.5">
                      <Sliders size={13} /> Solicitar Ajuste de Ponto
                    </p>
                    <form onSubmit={submitAdjustment} className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs text-slate-500 block mb-1.5">Data *</label>
                          <input
                            type="date" required
                            value={adjustForm.date}
                            onChange={e => setAdjustForm(f => ({ ...f, date: e.target.value }))}
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-slate-500 block mb-1.5">Tipo *</label>
                          <select
                            value={adjustForm.punchType}
                            onChange={e => setAdjustForm(f => ({ ...f, punchType: e.target.value }))}
                            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors"
                          >
                            <option value="ENTRADA">Entrada</option>
                            <option value="SAIDA_ALMOCO">Saída Almoço</option>
                            <option value="RETORNO_ALMOCO">Retorno Almoço</option>
                            <option value="SAIDA">Saída</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 block mb-1.5">Horário correto *</label>
                        <input
                          type="time" required
                          value={adjustForm.requestedTime}
                          onChange={e => setAdjustForm(f => ({ ...f, requestedTime: e.target.value }))}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="text-xs text-slate-500 block mb-1.5">Motivo * <span className="text-slate-600">(mín. 10 caracteres)</span></label>
                        <textarea
                          required minLength={10} rows={2}
                          value={adjustForm.reason}
                          onChange={e => setAdjustForm(f => ({ ...f, reason: e.target.value }))}
                          placeholder="Descreva o motivo do ajuste..."
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors resize-none placeholder-slate-400"
                        />
                      </div>
                      <Button type="submit" fullWidth loading={adjustLoading} size="sm">
                        <Sliders size={14} /> Enviar Solicitação
                      </Button>
                    </form>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>

        {/* Férias (saldo CLT) */}
        <MyVacationSection />

        {/* Assinaturas (holerite e espelho de ponto) */}
        <SignaturesSection />
      </div>

      {/* ── MODAL SELFIE ── */}
      {step === 'selfie' && (
        <div className="fixed inset-0 bg-black z-50 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-black/80">
            <p className="text-white font-semibold text-sm">Tire sua selfie para confirmar</p>
            <button onClick={cancelFlow} className="p-2 rounded-full hover:bg-white/10 text-white transition-colors"><X size={20} /></button>
          </div>

          {selfie.error ? (
            <div className="flex-1 flex items-center justify-center px-6">
              <div className="text-center">
                <AlertCircle size={48} className="text-red-400 mx-auto mb-3" />
                <p className="text-red-400 mb-4 text-sm">{selfie.error}</p>
                <Button variant="secondary" onClick={cancelFlow}>Voltar</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 relative overflow-hidden">
                <video ref={selfie.videoRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover" />
                {!selfie.ready && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black">
                    <Spinner size="lg" className="text-amber-500" />
                  </div>
                )}
                <canvas ref={selfie.canvasRef} className="hidden" />
              </div>
              <div className="p-5 bg-black/80">
                {toast?.type === 'error' && (
                  <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl p-3 text-sm mb-3">
                    <AlertCircle size={15} /> {toast.msg}
                  </div>
                )}
                <Button
                  fullWidth size="lg" variant="success"
                  onClick={captureAndPunch}
                  loading={loading}
                  disabled={!selfie.ready}
                >
                  <Camera size={20} />
                  {loading ? 'Registrando...' : 'Confirmar e Bater Ponto'}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── MODAL ODÔMETRO FORMULÁRIO ── */}
      {step === 'odo-form' && (
        <div className="fixed inset-0 bg-slate-100 z-50 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-white">
            <div>
              <p className="text-slate-900 font-bold flex items-center gap-2">
                <Car size={18} className="text-orange-600" />
                Quilometragem na {ODO_PHASE_LABEL[odoPhase].title}
                {isPrePunchOdo.current && <span className="text-orange-600/70 font-normal text-sm">— Passo 1 de 2</span>}
              </p>
              {isPrePunchOdo.current && (
                <p className="text-orange-600/80 text-xs mt-0.5">
                  Informe os km antes de registrar {ODO_PHASE_LABEL[odoPhase].title}
                </p>
              )}
            </div>
            <button onClick={cancelFlow} className="p-2 rounded-full hover:bg-slate-200 text-slate-500 transition-colors"><X size={18} /></button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
            {toast?.type === 'error' && (
              <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-600 rounded-xl p-3 text-sm">
                <AlertCircle size={15} /> {toast.msg}
              </div>
            )}

            <div>
              <label className="text-sm font-medium text-slate-500 block mb-2">
                Km {ODO_PHASE_LABEL[odoPhase].kmLabel} *
              </label>
              <input
                type="number" inputMode="decimal" placeholder="Ex: 120"
                value={odoKm} onChange={e => setOdoKm(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-2xl px-4 py-5 text-slate-900 text-3xl font-bold placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 text-center transition-colors"
              />
            </div>

            <div>
              <label className="text-sm font-medium text-slate-500 block mb-2">Foto do odômetro <span className="text-slate-600">(opcional)</span></label>
              {odoPhotoBlob ? (
                <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                  <CheckCircle2 size={18} className="text-emerald-700 shrink-0" />
                  <p className="flex-1 text-emerald-700 text-sm font-medium">Foto capturada</p>
                  <button onClick={openOdoCamera} className="text-xs text-slate-500 hover:text-slate-900 px-2 py-1 rounded-lg hover:bg-slate-200 transition-colors">Refazer</button>
                </div>
              ) : (
                <button onClick={openOdoCamera} className="w-full py-5 bg-slate-50 hover:bg-slate-200 border border-slate-300 border-dashed rounded-xl text-slate-500 hover:text-slate-900 transition-colors flex items-center justify-center gap-2 text-sm">
                  <Camera size={18} /> Tirar foto do odômetro
                </button>
              )}
            </div>

            {isPrePunchOdo.current ? (
              <Button fullWidth size="lg" onClick={continueToSelfie} className="mt-auto">
                <Camera size={18} />
                Continuar para selfie →
              </Button>
            ) : (
              <Button fullWidth size="lg" onClick={submitOdometer} loading={odoLoading} className="mt-auto">
                <CheckCircle2 size={18} />
                {odoLoading ? 'Salvando...' : 'Confirmar Quilometragem'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL CÂMERA ODÔMETRO ── */}
      {step === 'odo-camera' && (
        <div className="fixed inset-0 bg-black z-50 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-black/80">
            <p className="text-white font-semibold text-sm">Aponte para o odômetro</p>
            <button onClick={() => { odo.stop(); setStep('odo-form') }} className="p-2 rounded-full hover:bg-white/10 text-white transition-colors"><X size={20} /></button>
          </div>

          {odo.error ? (
            <div className="flex-1 flex items-center justify-center px-6">
              <div className="text-center">
                <AlertCircle size={48} className="text-red-400 mx-auto mb-3" />
                <p className="text-red-400 mb-4 text-sm">{odo.error}</p>
                <Button variant="secondary" onClick={() => { odo.stop(); setStep('odo-form') }}>Voltar</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 relative overflow-hidden">
                <video ref={odo.videoRef} autoPlay playsInline muted className="absolute inset-0 w-full h-full object-cover" />
                {!odo.ready && <div className="absolute inset-0 flex items-center justify-center bg-black"><Spinner size="lg" className="text-amber-500" /></div>}
                <canvas ref={odo.canvasRef} className="hidden" />
              </div>
              <div className="p-5 bg-black/80">
                <Button fullWidth size="lg" variant="primary" onClick={captureOdoPhoto} disabled={!odo.ready}>
                  <Camera size={20} /> Capturar Foto
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── MODAL REVISÃO DA FOTO DO ODÔMETRO ── */}
      {step === 'odo-review' && (
        <div className="fixed inset-0 bg-black z-50 flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 bg-black/80">
            <p className="text-white font-semibold text-sm">Confira a foto do odômetro</p>
            <button onClick={cancelFlow} className="p-2 rounded-full hover:bg-white/10 text-white transition-colors"><X size={20} /></button>
          </div>

          <div className="flex-1 relative overflow-hidden flex items-center justify-center bg-black">
            {pendingOdoUrl && (
              <img src={pendingOdoUrl} alt="Foto do odômetro capturada" className="max-w-full max-h-full object-contain" />
            )}
          </div>

          <div className="p-5 bg-black/80 space-y-3">
            <p className="text-slate-400 text-xs text-center">
              Confirme que dá pra ler os números do odômetro. Se estiver borrada ou ilegível, tire de novo.
            </p>
            <Button fullWidth size="lg" variant="success" onClick={confirmOdoPhoto}>
              <CheckCircle2 size={20} /> Está nítida, confirmar
            </Button>
            <Button fullWidth size="lg" variant="secondary" onClick={retakeOdoPhoto}>
              <RefreshCw size={18} /> Tirar novamente
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
