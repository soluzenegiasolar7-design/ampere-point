import { useEffect, useState } from 'react'
import { useAuthStore } from '../../stores/auth.store'
import { Trash2, Plus, Info } from 'lucide-react'
import { api } from '../../services/api'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'

interface Holiday { id: string; date: string; name: string; type: 'FERIADO' | 'FACULTATIVO' | 'DIA_UTIL'; unit: string | null }

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const UNITS = ['Natal', 'Caruaru']

// Nacionais (sem unidade) juntos; estaduais + municipais separados por região
const GROUPS: { title: string; match: (unit: string | null) => boolean }[] = [
  { title: 'Nacionais e pontos facultativos · todas as unidades', match: u => !u },
  { title: 'Natal · Rio Grande do Norte', match: u => u === 'Natal' },
  { title: 'Caruaru · Pernambuco', match: u => u === 'Caruaru' },
  { title: 'Outras unidades', match: u => !!u && !UNITS.includes(u) },
]

const inputCls = 'bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-sm focus:outline-none focus:border-orange-500 w-full'
const labelCls = 'text-xs text-slate-500 block mb-1'

// date é "somente data" (meia-noite UTC): formatar em UTC evita mostrar o dia anterior
function fmtDay(d: string) {
  const dt = new Date(d)
  return `${WEEKDAYS[dt.getUTCDay()]}, ${dt.toLocaleDateString('pt-BR', { timeZone: 'UTC' })}`
}

export default function HolidaysPanel() {
  const [year, setYear] = useState(new Date().getFullYear())
  const [items, setItems] = useState<Holiday[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [date, setDate] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<'FERIADO' | 'FACULTATIVO' | 'DIA_UTIL'>('FERIADO')
  const me = useAuthStore(s => s.user)
  const myUnit = me?.role === 'MANAGER' ? me.unit : undefined
  const [unit, setUnit] = useState(myUnit ?? '')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function load(y = year) {
    setLoading(true)
    setError('')
    try {
      const r = await api.get(`/api/holidays?year=${y}`)
      setItems(r.data)
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Erro ao carregar feriados')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(year) }, [year])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    try {
      await api.post('/api/holidays', { date, name, type, unit: unit || null })
      setMsg({ ok: true, text: `"${name}" cadastrado.` })
      setName('')
      const y = Number(date.slice(0, 4))
      if (y !== year) setYear(y); else load(y)
    } catch (e: any) {
      setMsg({ ok: false, text: e?.response?.data?.error || 'Erro ao cadastrar' })
    } finally {
      setSaving(false)
    }
  }

  async function remove(h: Holiday) {
    if (!confirm(`Excluir "${h.name}" (${fmtDay(h.date)})?`)) return
    try {
      await api.delete(`/api/holidays/${h.id}`)
      setItems(list => list.filter(x => x.id !== h.id))
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Erro ao excluir')
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <p className="text-sm font-semibold text-slate-900">Cadastrar feriado, ponto facultativo ou dia útil combinado</p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Data</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} required />
          </div>
          <div className="sm:col-span-1">
            <label className={labelCls}>Nome</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Ex.: São João" className={inputCls} required minLength={2} />
          </div>
          <div>
            <label className={labelCls}>Tipo</label>
            <select value={type} onChange={e => setType(e.target.value as any)} className={inputCls}>
              <option value="FERIADO">Feriado</option>
              <option value="FACULTATIVO">Ponto facultativo</option>
              <option value="DIA_UTIL">Dia útil combinado (ex.: sábado trabalhado)</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Vale para</label>
            <select value={unit} onChange={e => setUnit(e.target.value)} className={inputCls}>
              {myUnit
                ? <option value={myUnit}>Só {myUnit}</option>
                : <>
                    <option value="">Todas as unidades</option>
                    {UNITS.map(u => <option key={u} value={u}>Só {u}</option>)}
                  </>}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" loading={saving}><Plus size={14} /> Cadastrar</Button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</span>}
        </div>
        <p className="text-xs text-slate-500 flex items-start gap-1.5">
          <Info size={13} className="shrink-0 mt-0.5" />
          Feriado não é cobrado como dia sem ponto na auditoria. Ponto facultativo só aparece sinalizado. Fim de semana e feriado não cobram jornada no banco de horas (o que for trabalhado vira extra); para um sábado combinado cobrar a jornada normal, cadastre-o como dia útil combinado. Em auditorias já abertas, use “Reanalisar” para aplicar o que você cadastrar.
        </p>
      </form>

      <div className="bg-white border border-slate-200 rounded-2xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Calendário de {year}</p>
          <div className="flex items-center gap-1">
            <button onClick={() => setYear(y => y - 1)} className="px-2 py-1 text-sm text-slate-500 hover:text-slate-900">‹</button>
            <span className="text-sm font-semibold text-slate-900 tabular-nums">{year}</span>
            <button onClick={() => setYear(y => y + 1)} className="px-2 py-1 text-sm text-slate-500 hover:text-slate-900">›</button>
          </div>
        </div>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner size="lg" className="text-orange-600" /></div>
        ) : error ? (
          <p className="text-sm text-red-600 px-4 py-6">{error}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-10">Nenhum feriado cadastrado para {year}.</p>
        ) : (
          <div>
            {GROUPS.map(g => {
              const list = items.filter(h => g.match(h.unit))
              if (list.length === 0) return null
              return (
                <div key={g.title}>
                  <p className="px-4 py-2 bg-slate-50 border-y border-slate-100 text-xs font-semibold text-slate-600 uppercase tracking-wide">
                    {g.title} <span className="font-normal normal-case text-slate-400">· {list.length}</span>
                  </p>
                  <div className="divide-y divide-slate-100">
                    {list.map(h => (
                      <div key={h.id} className="flex items-center gap-3 px-4 py-2.5">
                        <span className="text-sm text-slate-600 w-32 shrink-0 tabular-nums">{fmtDay(h.date)}</span>
                        <span className="text-sm text-slate-900 flex-1 min-w-0">{h.name}</span>
                        {h.type === 'FERIADO' ? <Badge variant="danger">Feriado</Badge> : h.type === 'DIA_UTIL' ? <Badge variant="success">Dia útil combinado</Badge> : <Badge variant="info">Facultativo</Badge>}
                        <button onClick={() => remove(h)} title="Excluir" className="text-slate-400 hover:text-red-600 p-1">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
