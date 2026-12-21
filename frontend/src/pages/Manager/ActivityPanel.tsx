import { useEffect, useMemo, useState } from 'react'
import { Activity, Inbox, Clock, TrendingUp, FileText, CalendarDays, ShieldCheck, UserCog, Filter, Palmtree } from 'lucide-react'
import { api } from '../../services/api'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'

interface Employee { id: string; name: string; unit?: string }

interface ActivityItem {
  id: string; createdAt: string; category: string; action: string; summary: string
  actorId: string | null; actorName: string | null
  targetUserId: string | null; targetName: string | null
}

const CATEGORIES: Record<string, { label: string; icon: React.ReactNode; cls: string }> = {
  SOLICITACOES: { label: 'Solicitações', icon: <Inbox size={14} />, cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  PONTO: { label: 'Ponto', icon: <Clock size={14} />, cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  BANCO: { label: 'Banco de horas', icon: <TrendingUp size={14} />, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  HOLERITE: { label: 'Holerites', icon: <FileText size={14} />, cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  FERIADO: { label: 'Feriados', icon: <CalendarDays size={14} />, cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  AUDITORIA: { label: 'Auditoria', icon: <ShieldCheck size={14} />, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  FERIAS: { label: 'Férias', icon: <Palmtree size={14} />, cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  CADASTRO: { label: 'Cadastro', icon: <UserCog size={14} />, cls: 'bg-slate-100 text-slate-700 border-slate-200' },
}

// ações de decisão ganham cor própria para achar aprovações/recusas rápido
function actionTone(action: string) {
  if (/APROVAD/.test(action)) return 'text-emerald-700'
  if (/RECUSAD|BLOQUEAD/.test(action)) return 'text-red-600'
  return 'text-slate-900'
}

const inputCls = 'bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 w-full'
const labelCls = 'text-xs text-slate-500 block mb-1'

function dayLabel(iso: string) {
  const d = new Date(iso)
  const key = d.toLocaleDateString('en-CA')
  const today = new Date().toLocaleDateString('en-CA')
  const y = new Date(); y.setDate(y.getDate() - 1)
  if (key === today) return 'Hoje'
  if (key === y.toLocaleDateString('en-CA')) return 'Ontem'
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })
}

export default function ActivityPanel({ employees }: { employees: Employee[] }) {
  const [userId, setUserId] = useState('')
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [items, setItems] = useState<ActivityItem[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  const query = (c?: string) => {
    const p = new URLSearchParams()
    if (userId) p.set('userId', userId)
    if (category) p.set('category', category)
    if (from) p.set('from', from)
    if (to) p.set('to', to)
    if (c) p.set('cursor', c)
    return `/api/activities?${p.toString()}`
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api.get(query())
      .then(r => { if (!cancelled) { setItems(r.data.items); setCursor(r.data.nextCursor) } })
      .catch(e => { if (!cancelled) setError(e?.response?.data?.error || 'Erro ao carregar atividades') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId, category, from, to])

  async function loadMore() {
    if (!cursor) return
    setLoadingMore(true)
    try {
      const r = await api.get(query(cursor))
      setItems(list => [...list, ...r.data.items])
      setCursor(r.data.nextCursor)
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Erro ao carregar mais')
    } finally {
      setLoadingMore(false)
    }
  }

  const grouped = useMemo(() => {
    const map = new Map<string, ActivityItem[]>()
    for (const it of items) {
      const k = new Date(it.createdAt).toLocaleDateString('en-CA')
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(it)
    }
    return [...map.values()]
  }, [items])

  const hasFilter = userId || category || from || to

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Activity size={20} className="text-orange-600" /> Atividades
        </h2>
        <p className="text-slate-500 text-sm">Tudo o que foi feito no sistema: quem pediu, quem aprovou ou recusou, correções de ponto, banco de horas, feriados, auditorias e cadastros.</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Pessoa</label>
            <select value={userId} onChange={e => setUserId(e.target.value)} className={inputCls}>
              <option value="">Todas</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.name}{e.unit ? ` (${e.unit})` : ''}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Tipo</label>
            <select value={category} onChange={e => setCategory(e.target.value)} className={inputCls}>
              <option value="">Todos</option>
              {Object.entries(CATEGORIES).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>De</label>
            <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Até</label>
            <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={inputCls} />
          </div>
        </div>
        {hasFilter && (
          <button onClick={() => { setUserId(''); setCategory(''); setFrom(''); setTo('') }}
            className="mt-3 text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
            <Filter size={12} /> Limpar filtros
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><Spinner size="lg" className="text-orange-600" /></div>
      ) : error ? (
        <p className="text-sm text-red-600">{error}</p>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-12 text-center text-slate-500 text-sm">
          Nenhuma atividade {hasFilter ? 'com esses filtros' : 'registrada ainda'}.
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(group => (
            <div key={group[0].id} className="bg-white border border-slate-200 rounded-2xl">
              <p className="px-4 py-2.5 border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                {dayLabel(group[0].createdAt)}
              </p>
              <div className="divide-y divide-slate-100">
                {group.map(it => {
                  const cat = CATEGORIES[it.category] ?? CATEGORIES.CADASTRO
                  const showTarget = it.targetName && it.targetUserId !== it.actorId
                  return (
                    <div key={it.id} className="px-4 py-3 flex gap-3">
                      <span className="text-xs text-slate-500 tabular-nums w-11 shrink-0 pt-0.5">
                        {new Date(it.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className={`shrink-0 h-7 w-7 rounded-lg border flex items-center justify-center ${cat.cls}`} title={cat.label}>
                        {cat.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <span className="font-semibold text-slate-900">{it.actorName ?? 'Autor não registrado'}</span>
                          {showTarget && <span className="text-slate-500"> → {it.targetName}</span>}
                        </p>
                        <p className={`text-sm ${actionTone(it.action)}`}>{it.summary}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {cursor && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={loadMore} loading={loadingMore}>Carregar mais</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
