import { useCallback, useEffect, useState } from 'react'
import { AlertCircle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, Paperclip } from 'lucide-react'
import { api } from '../../services/api'
import { Card } from '../../components/ui/Card'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'

type PunchType = 'ENTRADA' | 'SAIDA_ALMOCO' | 'RETORNO_ALMOCO' | 'SAIDA'
type Times = Partial<Record<PunchType, string>>

interface Day {
  date: string
  punches: Partial<Record<PunchType, { time: string; adjusted: boolean }>>
  extraPunches: { type: PunchType; time: string }[]
  notes: string[]
  requested: Times
  absenceSent: boolean
  missing: PunchType[]
  problem: 'DIA_SEM_PONTO' | 'BATIDAS_INCOMPLETAS' | 'ORDEM_INVALIDA' | null
  status: 'OK' | 'PENDENTE' | 'EM_ANALISE'
}

interface Adjustment {
  id: string; date: string; punchType: PunchType; requestedTime: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'; reviewNote: string | null
}

const PUNCHES: { type: PunchType; label: string }[] = [
  { type: 'ENTRADA', label: 'Entrada' },
  { type: 'SAIDA_ALMOCO', label: 'Saída para o almoço' },
  { type: 'RETORNO_ALMOCO', label: 'Retorno do almoço' },
  { type: 'SAIDA', label: 'Saída' },
]
const LABEL = Object.fromEntries(PUNCHES.map(p => [p.type, p.label])) as Record<PunchType, string>
const WEEK = [['D', 'domingo'], ['S', 'segunda'], ['T', 'terça'], ['Q', 'quarta'], ['Q', 'quinta'], ['S', 'sexta'], ['S', 'sábado']]
const TZ = 'America/Recife'

const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ })
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}
const utc = (key: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${key.slice(0, 10)}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', ...opts })

function problemText(d: Day) {
  if (d.problem === 'DIA_SEM_PONTO') return 'Nenhuma batida neste dia.'
  if (d.missing.length) return `Faltou bater: ${d.missing.map(t => LABEL[t].toLowerCase()).join(', ')}.`
  if (d.extraPunches.length) return 'Há batida repetida neste dia. Se o horário certo não aparecer abaixo, fale com o gestor.'
  return 'As batidas estão fora de ordem. Confira os horários.'
}

export default function PendenciesSection({ refreshKey, onReportAbsence, notify }: {
  refreshKey: number
  onReportAbsence: (date: string) => void
  notify: (type: 'success' | 'error', msg: string) => void
}) {
  const today = todayKey()
  const thisMonth = today.slice(0, 7)
  const lastMonth = shiftMonth(thisMonth, -1)

  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(thisMonth)
  const [months, setMonths] = useState<Record<string, Day[]>>({})
  const [error, setError] = useState(false)
  const [history, setHistory] = useState<Adjustment[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [times, setTimes] = useState<Times>({})
  const [reason, setReason] = useState('')
  const [sending, setSending] = useState(false)

  const loadMonth = useCallback(async (m: string) => {
    const r = await api.get('/api/time-adjustments/my/month', { params: { month: m } })
    setMonths(prev => ({ ...prev, [m]: r.data.days }))
  }, [])

  // o aviso considera o mês atual e o anterior, para a pendência não sumir na virada do mês
  const loadAll = useCallback(async () => {
    setError(false)
    try {
      const [, , mine] = await Promise.all([loadMonth(thisMonth), loadMonth(lastMonth), api.get('/api/time-adjustments/my')])
      setHistory(mine.data)
    } catch { setError(true) }
  }, [loadMonth, thisMonth, lastMonth])

  useEffect(() => { loadAll() }, [loadAll, refreshKey])

  const pending = [...(months[lastMonth] ?? []), ...(months[thisMonth] ?? [])].filter(d => d.status === 'PENDENTE')
  const loaded = !!months[thisMonth] && !!months[lastMonth]
  const days = months[month]
  const day = days?.find(d => d.date === selected) ?? null

  const goTo = (m: string) => {
    setMonth(m)
    setSelected(null)
    setError(false)
    if (!months[m]) loadMonth(m).catch(() => setError(true))
  }

  const select = (d: Day) => {
    setSelected(d.date)
    setReason('')
    setTimes(Object.fromEntries(PUNCHES.map(({ type }) => [type, d.requested[type] ?? d.punches[type]?.time ?? ''])))
  }

  const openPending = (d: Day) => {
    setOpen(true)
    setMonth(d.date.slice(0, 7))
    select(d)
  }

  const changed = day
    ? PUNCHES.filter(({ type }) => !day.requested[type] && times[type] && times[type] !== day.punches[type]?.time)
    : []

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!day) return
    if (!changed.length) { notify('error', 'Preencha ou corrija pelo menos um horário'); return }
    const filled = PUNCHES.map(p => times[p.type]).filter((t): t is string => !!t)
    if (filled.some((t, i) => i > 0 && t <= filled[i - 1])) {
      notify('error', 'Os horários precisam estar em ordem, da entrada até a saída')
      return
    }
    setSending(true)
    try {
      await api.post('/api/time-adjustments/day', {
        date: day.date, reason: reason.trim(),
        punches: changed.map(({ type }) => ({ punchType: type, requestedTime: times[type] })),
      })
      notify('success', 'Pedido enviado! Aguarde a análise do gestor.')
      setSelected(null)
      await Promise.all([loadAll(), loadMonth(month).catch(() => {})])
    } catch (err: any) {
      notify('error', err.response?.data?.error || 'Não foi possível enviar o pedido')
    } finally {
      setSending(false)
    }
  }

  const [y, m] = month.split('-').map(Number)
  const blanks = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const inputCls = 'bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 disabled:bg-slate-100 disabled:text-slate-500'

  return (
    <Card className={`p-4 ${pending.length ? 'border-red-300' : ''}`}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center justify-between gap-2 text-left">
        <span className="text-sm font-semibold text-slate-700 flex items-center gap-2">
          <CalendarDays size={16} className="text-orange-600 shrink-0" /> Pendências de ponto
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {loaded && (pending.length
            ? <Badge variant="danger">{pending.length} dia{pending.length > 1 ? 's' : ''}</Badge>
            : <Badge variant="success"><CheckCircle2 size={11} /> Em dia</Badge>)}
          <ChevronRight size={16} className={`text-slate-500 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
        </span>
      </button>

      {!open && pending.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {pending.slice(-3).reverse().map(d => (
            <button key={d.date} onClick={() => openPending(d)} className="w-full flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-red-700">{utc(d.date, { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                <span className="block text-xs text-slate-600">{problemText(d)}</span>
              </span>
              <span className="text-xs font-semibold text-red-700 shrink-0">Resolver</span>
            </button>
          ))}
          {pending.length > 3 && <button onClick={() => setOpen(true)} className="w-full py-1.5 text-xs font-semibold text-orange-700">Ver todas no calendário</button>}
        </div>
      )}

      {open && (
        <div className="mt-4 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <button onClick={() => goTo(shiftMonth(month, -1))} aria-label="Mês anterior" className="p-2.5 rounded-lg text-orange-600 hover:bg-slate-100"><ChevronLeft size={18} /></button>
              <p className="text-sm font-semibold text-slate-900 first-letter:uppercase">{utc(`${month}-01`, { month: 'long', year: 'numeric' })}</p>
              <button onClick={() => goTo(shiftMonth(month, 1))} disabled={month >= thisMonth} aria-label="Próximo mês" className="p-2.5 rounded-lg text-orange-600 hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={18} /></button>
            </div>
            {error ? (
              <div className="py-6 text-center">
                <p className="text-sm text-slate-600">Não foi possível carregar suas pendências.</p>
                <button onClick={() => { loadAll(); loadMonth(month).catch(() => setError(true)) }} className="mt-2 text-sm font-semibold text-orange-700">Tentar de novo</button>
              </div>
            ) : !days ? (
              <div className="flex justify-center py-8"><Spinner size="lg" className="text-orange-600" /></div>
            ) : (
              <>
                <div className="grid grid-cols-7 gap-1 text-center">
                  {WEEK.map(([l, name]) => <span key={name} aria-label={name} className="text-xs text-slate-500 py-1">{l}</span>)}
                  {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
                  {Array.from({ length: total }, (_, i) => {
                    const key = `${month}-${String(i + 1).padStart(2, '0')}`
                    const d = days.find(x => x.date === key)
                    const cls = !d ? 'text-slate-300'
                      : d.status === 'PENDENTE' ? 'bg-red-100 text-red-700 font-bold'
                      : d.status === 'EM_ANALISE' ? 'bg-amber-100 text-amber-800 font-bold'
                      : 'text-slate-700 hover:bg-slate-100'
                    const st = d?.status === 'PENDENTE' ? ', com pendência' : d?.status === 'EM_ANALISE' ? ', em análise' : ''
                    return (
                      <button key={key} disabled={!d} onClick={() => d && select(d)} aria-pressed={selected === key}
                        aria-label={`${utc(key, { day: 'numeric', month: 'long' })}${st}`}
                        className={`h-10 rounded-lg text-sm tabular-nums ${cls} ${selected === key ? 'ring-2 ring-orange-600' : key === today ? 'ring-1 ring-slate-400' : ''}`}>
                        {i + 1}
                      </button>
                    )
                  })}
                </div>
                <div className="mt-2 flex gap-4 text-xs text-slate-600">
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-red-200" /> Pendente</span>
                  <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-200" /> Em análise</span>
                </div>
              </>
            )}
          </div>

          {!error && days && !day && <p className="text-xs text-slate-500">Toque em um dia para ver as batidas e pedir um ajuste.</p>}

          {!error && day && (
            <form onSubmit={submit} className="rounded-xl bg-slate-50 p-3 space-y-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 first-letter:uppercase">{utc(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                {day.status === 'PENDENTE' && <p className="mt-0.5 text-xs text-red-700 flex items-start gap-1.5"><AlertCircle size={14} className="shrink-0 mt-px" /> {problemText(day)}</p>}
                {day.status === 'EM_ANALISE' && <p className="mt-0.5 text-xs text-amber-800">{day.absenceSent ? 'Falta ou atestado enviado, aguardando o gestor.' : 'Pedido de ajuste aguardando o gestor.'}</p>}
                {day.notes.filter(n => n !== 'Sem ponto').length > 0 && <p className="mt-0.5 text-xs text-slate-500">{day.notes.filter(n => n !== 'Sem ponto').join(' · ')}</p>}
              </div>

              <div className="space-y-2">
                {PUNCHES.map(({ type, label }) => {
                  const original = day.punches[type]?.time
                  const waiting = !!day.requested[type]
                  return (
                    <div key={type} className="flex items-center justify-between gap-3">
                      <label htmlFor={`pend-${type}`} className="min-w-0">
                        <span className="block text-sm text-slate-700">{label}</span>
                        <span className={`block text-xs ${!original && day.missing.includes(type) && !waiting ? 'text-red-700' : 'text-slate-500'}`}>
                          {waiting ? `Em análise${original ? ` · batida às ${original}` : ''}` : original ? `Batida às ${original}` : 'Sem batida'}
                        </span>
                      </label>
                      <input id={`pend-${type}`} type="time" value={times[type] ?? ''} disabled={waiting}
                        onChange={e => { const v = e.target.value; setTimes(t => ({ ...t, [type]: v })) }}
                        className={`${inputCls} w-32 shrink-0 tabular-nums`} />
                    </div>
                  )
                })}
              </div>

              <div>
                <label htmlFor="pend-reason" className="text-xs text-slate-600 block mb-1.5">Por que o ajuste é necessário? * <span className="text-slate-500">(mín. 10 caracteres)</span></label>
                <textarea id="pend-reason" required minLength={10} rows={2} value={reason} onChange={e => setReason(e.target.value)}
                  placeholder="Ex.: esqueci de bater o ponto na saída" className={`${inputCls} w-full resize-none placeholder-slate-400`} />
              </div>
              <Button type="submit" fullWidth size="sm" loading={sending} disabled={!changed.length}>
                <Clock size={14} /> Solicitar ajuste
              </Button>
              {day.status === 'PENDENTE' && (
                <button type="button" onClick={() => onReportAbsence(day.date)} className="w-full py-2 text-xs font-semibold text-orange-700 flex items-center justify-center gap-1.5">
                  <Paperclip size={13} /> {day.problem === 'DIA_SEM_PONTO' ? 'Não trabalhei: informar falta ou atestado' : 'Informar falta ou atestado'}
                </button>
              )}
            </form>
          )}

          <div>
            <p className="text-xs text-slate-500 mb-1.5">Últimos pedidos de ajuste</p>
            {history.length === 0 ? <p className="text-xs text-slate-500">Nenhum pedido enviado.</p> : (
              <div className="space-y-1.5">
                {history.slice(0, 8).map(a => (
                  <div key={a.id} className="flex items-center justify-between gap-2 bg-slate-100 rounded-lg px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-700">{utc(a.date, { day: '2-digit', month: '2-digit' })} · {LABEL[a.punchType]} às {new Date(a.requestedTime).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}</p>
                      {a.reviewNote && <p className="text-xs text-slate-500">Gestor: {a.reviewNote}</p>}
                    </div>
                    {a.status === 'APPROVED' ? <Badge variant="success">Aprovado</Badge>
                      : a.status === 'REJECTED' ? <Badge variant="danger">Recusado</Badge>
                      : <Badge variant="warning" className="shrink-0 whitespace-nowrap">Em análise</Badge>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
