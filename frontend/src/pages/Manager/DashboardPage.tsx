import { useEffect, useState } from 'react'
import {
  Users, Clock, AlertTriangle, CheckCircle2, ShieldAlert, Timer, Cake,
  ClipboardList, CalendarDays, Palmtree, FileClock, ArrowUpRight, ArrowDownRight, UserX, ChevronRight,
} from 'lucide-react'
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { api } from '../../services/api'
import { Spinner } from '../../components/ui/Spinner'
import { HourBankList } from '../../components/shared/HourBankList'

interface Employee { id: string; name: string; unit?: string }

interface Props {
  employees: Employee[]
  inField: number
  absentEmps: Employee[]
  onLunchEmps: Employee[]
  onNavigateRH: () => void
  onNavigateMapa: () => void
}

interface Overview {
  month: string
  headcount: { active: number; inactive: number; newThisMonth: number; terminatedThisMonth: number; newPct: number }
  turnover: { month: string; hires: number; terminations: number; headcount: number; rate: number }[]
  overtime: { series: { month: string; hours: number }[]; totalHours: number; avgHours: number; variationPct: number | null }
  compliance: { findingsTotal: number; findingsOpen: number; findingsIrregular: number; auditsOpen: number }
  birthdays: { id: string; name: string; day: number; age: number; isToday: boolean }[]
  missingBirthDate: number
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

const tooltipStyle = { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, fontSize: 12 }
const axisTick = { fill: '#64748b', fontSize: 11 }

function initials(name: string) {
  const p = name.trim().split(/\s+/)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
}

function fmtHours(h: number) {
  return `${h.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}h`
}

function HeroCard({ gradient, icon, kicker, title, big, rows, badge, footer }: {
  gradient: string
  icon: React.ReactNode
  kicker: string
  title: string
  big?: React.ReactNode
  rows: { label: string; value: React.ReactNode }[]
  badge?: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <div className={`relative rounded-2xl p-4 text-white shadow-sm overflow-hidden bg-gradient-to-br ${gradient}`}>
      <div className="absolute -right-6 -bottom-8 w-32 h-32 rounded-full bg-white/10" aria-hidden />
      <div className="flex items-start justify-between gap-3 relative">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-white/20 flex items-center justify-center">{icon}</div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/75">{kicker}</p>
            <p className="text-base font-bold leading-tight truncate">{title}</p>
          </div>
        </div>
        {badge ?? (big !== undefined && <p className="text-3xl font-bold leading-none tabular-nums">{big}</p>)}
      </div>
      <dl className="mt-4 space-y-1.5 relative">
        {rows.map(r => (
          <div key={r.label} className="flex items-center gap-3 text-sm">
            <dt className="w-24 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/70">{r.label}</dt>
            <dd className="font-semibold tabular-nums">{r.value}</dd>
          </div>
        ))}
      </dl>
      {footer && <div className="relative mt-3">{footer}</div>}
    </div>
  )
}

function Panel({ title, icon, right, children, className = '' }: {
  title: string; icon?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string
}) {
  return (
    <section className={`bg-white border border-slate-200 rounded-2xl p-4 ${className}`}>
      <header className="flex items-center justify-between gap-2 mb-3">
        <h2 className="text-xs font-semibold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
          {icon}{title}
        </h2>
        {right}
      </header>
      {children}
    </section>
  )
}

export default function DashboardPage({ employees, inField, absentEmps, onLunchEmps, onNavigateRH, onNavigateMapa }: Props) {
  const [loading, setLoading] = useState(true)
  const [overview, setOverview] = useState<Overview | null>(null)
  const [hourBank, setHourBank] = useState<any[]>([])
  const [pendingCounts, setPendingCounts] = useState({ absences: 0, vacations: 0, dayOffs: 0, adjustments: 0 })

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      const safe = <T,>(p: Promise<{ data: T }>, fallback: T) => p.then(r => r.data).catch(() => fallback)
      const [ov, hb, abs, vac, doff, adj] = await Promise.all([
        safe<Overview | null>(api.get('/api/dashboard/overview'), null),
        safe<any[]>(api.get('/api/hour-bank/team'), []),
        safe<any[]>(api.get('/api/absences?status=PENDING'), []),
        safe<any[]>(api.get('/api/vacations?status=PENDING'), []),
        safe<any[]>(api.get('/api/day-offs?status=PENDING'), []),
        safe<any[]>(api.get('/api/time-adjustments?status=PENDING'), []),
      ])
      if (cancelled) return
      setOverview(ov)
      setHourBank(hb)
      setPendingCounts({ absences: abs.length, vacations: vac.length, dayOffs: doff.length, adjustments: adj.length })
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [])

  if (loading) {
    return <div className="h-full flex items-center justify-center"><Spinner size="lg" className="text-orange-600" /></div>
  }

  const expiring = hourBank.filter(hb => hb.expiringMinutes > 0)
  const expiringHours = expiring.reduce((sum, hb) => sum + hb.expiringHours, 0)
  const pendingTotal = pendingCounts.absences + pendingCounts.vacations + pendingCounts.dayOffs + pendingCounts.adjustments
  const monthName = MONTHS[new Date().getMonth()]

  const hc = overview?.headcount
  const ot = overview?.overtime
  const cp = overview?.compliance
  const turnover = overview?.turnover ?? []
  const lastTurnover = turnover[turnover.length - 1]?.rate ?? 0

  const pendencies = [
    { icon: <ClipboardList size={15} />, empty: 'Nenhuma ausência ou atestado pendente', some: 'ausência(s)/atestado(s) para analisar', count: pendingCounts.absences, tag: 'Ausências' },
    { icon: <Palmtree size={15} />, empty: 'Nenhum pedido de férias pendente', some: 'pedido(s) de férias para aprovar', count: pendingCounts.vacations, tag: 'Férias' },
    { icon: <CalendarDays size={15} />, empty: 'Nenhum pedido de folga pendente', some: 'pedido(s) de folga para aprovar', count: pendingCounts.dayOffs, tag: 'Folgas' },
    { icon: <FileClock size={15} />, empty: 'Nenhum ajuste de ponto pendente', some: 'ajuste(s) de ponto para aprovar', count: pendingCounts.adjustments, tag: 'Ponto' },
  ]

  const alerts: { label: string; onClick: () => void }[] = []
  if (absentEmps.length > 0) alerts.push({ label: `${absentEmps.length} funcionário(s) ausente(s) hoje`, onClick: onNavigateMapa })
  if (expiring.length > 0) alerts.push({ label: `${expiring.length} funcionário(s) com banco de horas vencendo (${expiringHours.toFixed(1)}h)`, onClick: onNavigateRH })
  if (cp && cp.findingsOpen > 0) alerts.push({ label: `${cp.findingsOpen} achado(s) de auditoria de ponto sem análise`, onClick: onNavigateRH })
  if (pendingTotal > 0) alerts.push({ label: `${pendingTotal} solicitação(ões) aguardando aprovação`, onClick: onNavigateRH })
  if (overview && overview.missingBirthDate > 0) alerts.push({ label: `${overview.missingBirthDate} funcionário(s) ativo(s) sem data de nascimento`, onClick: onNavigateMapa })

  const variation = ot?.variationPct

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Visão geral da equipe</h1>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Painel do gestor</p>
      </div>

      {/* Cartões principais */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <HeroCard
          gradient="from-orange-500 to-amber-500"
          icon={<Users size={20} />}
          kicker="Quadro de pessoal"
          title="Colaboradores ativos"
          big={hc?.active ?? employees.length}
          rows={[
            { label: 'Em campo', value: `${inField} · ${onLunchEmps.length} almoço · ${absentEmps.length} ausente${absentEmps.length !== 1 ? 's' : ''}` },
            {
              label: 'Novos no mês',
              value: <span className="inline-flex items-center gap-2">{hc?.newThisMonth ?? 0}
                {hc && hc.newThisMonth > 0 && <span className="text-[10px] bg-white/25 rounded-md px-1.5 py-0.5">+{hc.newPct}%</span>}
              </span>,
            },
            { label: 'Inativos', value: hc?.inactive ?? '—' },
          ]}
        />
        <HeroCard
          gradient="from-emerald-600 to-teal-500"
          icon={<Timer size={20} />}
          kicker="Jornada"
          title="Horas extras (6 meses)"
          rows={[
            { label: 'Acumulado', value: fmtHours(ot?.totalHours ?? 0) },
            { label: 'Média/mês', value: fmtHours(ot?.avgHours ?? 0) },
            {
              label: 'Variação',
              value: variation === null || variation === undefined ? '—' : (
                <span className="inline-flex items-center gap-1">
                  {variation >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {Math.abs(variation).toLocaleString('pt-BR')}% vs mês anterior
                </span>
              ),
            },
          ]}
        />
        <HeroCard
          gradient="from-rose-600 to-pink-500"
          icon={<ShieldAlert size={20} />}
          kicker="Auditoria de ponto"
          title="Risco trabalhista"
          badge={cp && cp.findingsOpen > 0
            ? <span className="text-[10px] font-bold uppercase tracking-wider bg-white/25 rounded-lg px-2 py-1">Atenção</span>
            : undefined}
          big={cp ? undefined : '—'}
          rows={[
            { label: 'Achados', value: cp?.findingsTotal ?? 0 },
            { label: 'Sem análise', value: cp?.findingsOpen ?? 0 },
            { label: 'Irregulares', value: `${cp?.findingsIrregular ?? 0} · ${cp?.auditsOpen ?? 0} auditoria(s) aberta(s)` },
          ]}
        />
      </div>

      {/* Gráficos + pendências */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel
          title="Turnover mensal"
          icon={<UserX size={13} />}
          right={<span className="text-xs font-bold text-orange-700 bg-orange-50 rounded-lg px-2 py-0.5">{lastTurnover.toLocaleString('pt-BR')}%</span>}
        >
          {turnover.length === 0 ? <p className="text-slate-500 text-sm text-center py-12">Sem dados</p> : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={turnover} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="turnoverFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ea580c" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#ea580c" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={axisTick} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="%" allowDecimals={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any, _n: any, item: any) => [
                    `${Number(v).toLocaleString('pt-BR')}% · ${item.payload.hires} admissão(ões), ${item.payload.terminations} desligamento(s)`,
                    'Turnover',
                  ]}
                />
                <Area type="monotone" dataKey="rate" stroke="#ea580c" strokeWidth={2} fill="url(#turnoverFill)" dot={{ r: 3, fill: '#fff', stroke: '#ea580c', strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel
          title="Horas extras por mês"
          icon={<Timer size={13} />}
          right={<span className="text-xs font-bold text-emerald-700 bg-emerald-50 rounded-lg px-2 py-0.5">{fmtHours(ot?.totalHours ?? 0)}</span>}
        >
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={ot?.series ?? []} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="month" tick={axisTick} axisLine={{ stroke: '#e2e8f0' }} tickLine={false} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} unit="h" allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [fmtHours(Number(v)), 'Horas extras']} />
              <Bar dataKey="hours" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel
          title="Aguardando aprovação"
          icon={<ClipboardList size={13} />}
          right={pendingTotal > 0
            ? <span className="text-xs font-bold text-red-700 bg-red-50 rounded-lg px-2 py-0.5">{pendingTotal}</span>
            : <span className="text-xs font-bold text-emerald-700 bg-emerald-50 rounded-lg px-2 py-0.5">em dia</span>}
        >
          <ul className="space-y-2">
            {pendencies.map(p => (
              <li key={p.tag}>
                <button onClick={onNavigateRH}
                  className="w-full flex items-center gap-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-3 py-2.5 text-left transition-colors">
                  <span className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center shrink-0">{p.icon}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-slate-800">
                      {p.count === 0 ? p.empty : `${p.count} ${p.some}`}
                    </span>
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{p.tag}</span>
                  </span>
                  {p.count > 0 && <ChevronRight size={15} className="text-slate-400" />}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {/* Banco de horas + alertas + aniversariantes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel title="Saldo do banco de horas" icon={<Clock size={13} />} className="lg:col-span-2">
          <div className="max-h-[420px] overflow-y-auto pr-1">
            <HourBankList data={hourBank} compact />
          </div>
        </Panel>

        <div className="space-y-4">
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <header className={`px-4 py-2.5 flex items-center gap-2 text-white text-xs font-semibold uppercase tracking-wide ${alerts.length ? 'bg-rose-600' : 'bg-emerald-600'}`}>
              <AlertTriangle size={14} /> Alertas
            </header>
            <div className="p-3">
              {alerts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-6 gap-2 text-slate-500">
                  <CheckCircle2 size={22} className="text-emerald-700" />
                  <p className="text-xs">Nenhum alerta no momento</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {alerts.map((a, i) => (
                    <button key={i} onClick={a.onClick}
                      className="w-full text-left flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2 hover:bg-red-100 transition-colors">
                      <AlertTriangle size={14} className="text-red-600 shrink-0 mt-0.5" />
                      <span className="text-xs text-red-700">{a.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <Panel title={`Aniversariantes de ${monthName}`} icon={<Cake size={13} />}>
            {!overview || overview.birthdays.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">Nenhum aniversariante este mês</p>
            ) : (
              <ul className="grid grid-cols-2 gap-2">
                {overview.birthdays.map(b => (
                  <li key={b.id} className={`rounded-xl border px-2 py-3 text-center ${b.isToday ? 'bg-orange-50 border-orange-200' : 'bg-slate-50 border-slate-200'}`}>
                    <span className="mx-auto w-10 h-10 rounded-full bg-orange-100 text-orange-700 font-bold text-sm flex items-center justify-center">{initials(b.name)}</span>
                    <p className="mt-2 text-xs font-semibold text-slate-800 leading-tight line-clamp-2" title={b.name}>{b.name}</p>
                    <p className="text-[10px] font-bold text-orange-700 mt-1">{b.isToday ? 'HOJE' : `DIA ${String(b.day).padStart(2, '0')}`}</p>
                    <p className="text-[10px] text-slate-500">{b.age} anos</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}
