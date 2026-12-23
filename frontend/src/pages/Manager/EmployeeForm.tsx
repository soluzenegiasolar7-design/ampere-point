import { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { AlertCircle, CheckCircle2, UserPlus, UserX } from 'lucide-react'
import { api } from '../../services/api'
import { Button } from '../../components/ui/Button'

// Cadastro de funcionário no mesmo caminho do FacePonto: um cadastro simplificado (o essencial
// para a pessoa começar a bater ponto) e o completo em quatro abas.

export const SCHEDULES: Record<string, string> = {
  '5x2': 'Segunda a sexta (5x2)',
  '6x1': 'Segunda a sábado (6x1)',
  '5x2_sab': 'Segunda a sexta + sábado meio período',
  estagio: 'Estágio (segunda a sexta, até 6h por dia)',
}
const SHIFTS: [string, string][] = [['4', '4h'], ['5', '5h'], ['6', '6h'], ['7.333', '7h20'], ['8', '8h'], ['8.4', '8h24'], ['8.8', '8h48']]
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')

const hm = (n: number) => { const m = Math.round(n * 60); return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` }
export function scheduleHint(schedule: string, hours: number) {
  const week = schedule === '6x1' ? hours * 6 : schedule === '5x2_sab' ? hours * 5.5 : hours * 5
  const sat = schedule === '6x1' ? `, sábado ${hm(hours)}` : schedule === '5x2_sab' ? `, sábado ${hm(hours / 2)}` : ', sábado e domingo de folga'
  return `Segunda a sexta ${hm(hours)}${sat} · ${hm(week)} por semana${schedule === 'estagio' ? ' · Lei do Estágio: até 6h por dia e 30h por semana' : ''}`
}
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '')

const EMPTY = {
  name: '', email: '', password: '', cpf: '', registration: '', gender: '', birthDate: '',
  isPcd: false, isApprentice: false, inProbation: false,
  cep: '', uf: '', street: '', number: '', district: '', city: '', complement: '',
  phone: '', rg: '', voterId: '', cnh: '', pis: '',
  unit: 'Natal', role: 'EMPLOYEE', jobTitle: '', salary: '',
  workSchedule: '5x2', contractHours: '8', hireDate: '', hourBankStart: '',
  hasInitialBalance: false, balanceSign: '+', balanceTime: '',
  bank: '', accountType: 'corrente', agency: '', account: '', pix: '',
}
type Form = typeof EMPTY

function fromEmployee(e: any): Form {
  const a = e.address ?? {}, b = e.bankInfo ?? {}
  return {
    ...EMPTY,
    name: e.name ?? '', email: e.email ?? '', cpf: e.cpf ?? '', registration: e.registration ?? '', gender: e.gender ?? '',
    birthDate: day(e.birthDate), isPcd: !!e.isPcd, isApprentice: !!e.isApprentice, inProbation: !!e.inProbation,
    cep: a.cep ?? '', uf: a.uf ?? '', street: a.street ?? '', number: a.number ?? '', district: a.district ?? '', city: a.city ?? '', complement: a.complement ?? '',
    phone: e.phone ?? '', rg: e.rg ?? '', voterId: e.voterId ?? '', cnh: e.cnh ?? '', pis: e.pis ?? '',
    unit: e.unit || 'Natal', role: e.role ?? 'EMPLOYEE', jobTitle: e.jobTitle ?? '', salary: e.salary != null ? String(e.salary) : '',
    workSchedule: e.workSchedule || '5x2', contractHours: String(e.contractHours ?? 8), hireDate: day(e.hireDate), hourBankStart: day(e.hourBankStart),
    bank: b.bank ?? '', accountType: b.accountType ?? 'corrente', agency: b.agency ?? '', account: b.account ?? '', pix: b.pix ?? '',
  }
}

// corpo da requisição a partir do formulário (strings vazias viram null)
function toPayload(f: Form) {
  const n = (v: string) => v.trim() || null
  const anyOf = (o: Record<string, string>) => (Object.values(o).some(v => v.trim()) ? o : null)
  return {
    name: f.name.trim(), cpf: n(f.cpf), registration: n(f.registration), gender: n(f.gender) as any, birthDate: n(f.birthDate),
    isPcd: f.isPcd, isApprentice: f.isApprentice, inProbation: f.inProbation,
    address: anyOf({ cep: f.cep, uf: f.uf, street: f.street, number: f.number, district: f.district, city: f.city, complement: f.complement }),
    phone: n(f.phone), rg: n(f.rg), voterId: n(f.voterId), cnh: n(f.cnh), pis: n(f.pis),
    unit: f.unit, role: f.role, jobTitle: n(f.jobTitle), salary: f.salary ? Number(f.salary.replace(',', '.')) : null,
    workSchedule: f.workSchedule, contractHours: Number(f.contractHours) || 8, hireDate: n(f.hireDate), hourBankStart: n(f.hourBankStart),
    bankInfo: anyOf({ bank: f.bank, accountType: f.bank || f.agency || f.account || f.pix ? f.accountType : '', agency: f.agency, account: f.account, pix: f.pix }),
  }
}
function balanceMinutes(f: Form) {
  if (!f.hasInitialBalance) return 0
  const m = f.balanceTime.match(/^(\d{1,4})(?::(\d{1,2}))?$/)
  if (!m) return 0
  const min = Number(m[1]) * 60 + Number(m[2] ?? 0)
  return f.balanceSign === '-' ? -min : min
}

const TABS = ['Info. pessoais', 'Info. da empresa', 'Jornada e banco de horas', 'Dados bancários'] as const

// Funções da Ampere: aparecem como lista no cadastro do funcionário
export const JOB_TITLES = [
  'Técnico em eletrotécnica', 'Gerente de projetos', 'Gerente de RH', 'Gerente comercial',
  'Assistente administrativo', 'Ajudante de eletricista', 'Vendedor Júnior', 'Vendedor Pleno',
  'Agente de vendas e serviços', 'Estagiário',
]

export default function EmployeeForm({ mode, employee, myUnit, isAdmin, onSaved, onInactivate }: {
  mode: 'create' | 'edit'
  employee?: any
  myUnit?: string | null
  isAdmin: boolean
  jobTitles: string[]
  onSaved: () => void
  onInactivate?: () => void
}) {
  const fresh = () => ({ ...EMPTY, unit: myUnit || 'Natal', hireDate: today(), hourBankStart: today() })
  const [f, setF] = useState<Form>(() => (employee ? fromEmployee(employee) : fresh()))
  const [initial, setInitial] = useState<Form | null>(null)
  const [full, setFull] = useState(mode === 'edit')
  const [tab, setTab] = useState(0)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [cepMsg, setCepMsg] = useState('')

  // edição: carrega a ficha completa (endereço, documentos, salário e banco só vêm por essa rota)
  useEffect(() => {
    if (mode !== 'edit' || !employee) return
    let alive = true
    api.get(`/api/users/${employee.id}/ficha`).then(r => { if (alive) { const v = fromEmployee(r.data); setF(v); setInitial(v) } })
      .catch(() => { if (alive) setInitial(fromEmployee(employee)) })
    return () => { alive = false }
  }, [mode, employee?.id])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(p => ({ ...p, [k]: v }))
  const inputCls = 'w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 text-sm placeholder-slate-400 focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-colors disabled:bg-slate-100 disabled:text-slate-500'
  const labelCls = 'text-xs font-medium text-slate-500 block mb-1.5'
  const text = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label className={labelCls} htmlFor={`ef-${k}`}>{label}</label>
      <input id={`ef-${k}`} className={inputCls} value={f[k] as string} onChange={e => set(k, e.target.value as any)} {...props} /></div>
  )
  const check = (k: 'isPcd' | 'isApprentice' | 'inProbation', label: string) => (
    <label className="flex items-center gap-2.5 text-sm text-slate-700 py-1 cursor-pointer">
      <input type="checkbox" className="w-4 h-4 accent-orange-500" checked={f[k]} onChange={e => set(k, e.target.checked)} /> {label}
    </label>
  )
  const section = (title: string) => <h3 className="text-[11px] font-bold tracking-wider text-slate-500 uppercase border-b border-slate-200 pb-1.5 mt-2">{title}</h3>
  const roleOptions = <>
    <option value="EMPLOYEE">Funcionário</option><option value="MANAGER">Gestor</option>
    {isAdmin && <><option value="ADMIN">Admin</option><option value="ACCOUNTANT">Contabilidade (só férias)</option></>}
  </>

  async function lookupCep(cep: string) {
    const d = cep.replace(/\D/g, '')
    if (d.length !== 8) return
    setCepMsg('Buscando endereço…')
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`).then(x => x.json())
      if (r.erro) { setCepMsg('CEP não encontrado'); return }
      setF(p => ({ ...p, uf: r.uf || p.uf, city: r.localidade || p.city, district: r.bairro || p.district, street: r.logradouro || p.street }))
      setCepMsg('')
    } catch { setCepMsg('Não foi possível buscar o CEP — preencha à mão') }
  }

  // ── blocos de campos ──
  const basics = <>
    {text('name', 'Nome completo *', { required: true, placeholder: 'João Silva' })}
    <div className="grid grid-cols-2 gap-3">
      {text('cpf', 'CPF', { placeholder: '000.000.000-00' })}
      {text('registration', 'Matrícula', { placeholder: 'Opcional' })}
    </div>
    {mode === 'create'
      ? <>{text('email', 'E-mail (login) *', { type: 'email', required: true, placeholder: 'joao@ampere.com' })}
          {text('password', 'Senha inicial *', { type: 'password', required: true, minLength: 6, placeholder: 'Mínimo 6 caracteres' })}</>
      : <>{text('email', 'E-mail (login)', { disabled: true })}
          {text('password', 'Nova senha (deixe em branco para manter)', { type: 'password', minLength: 6, placeholder: '••••••' })}</>}
    <div className="grid grid-cols-2 gap-3">
      <div><label className={labelCls}>Sexo</label><select className={inputCls} value={f.gender} onChange={e => set('gender', e.target.value)}>
        <option value="">Prefiro não informar</option><option value="F">Feminino</option><option value="M">Masculino</option><option value="O">Outro</option></select></div>
      {text('birthDate', 'Data de nascimento', { type: 'date' })}
    </div>
  </>
  const company = <>
    <div className="grid grid-cols-2 gap-3">
      <div><label className={labelCls}>Unidade *</label><select className={inputCls} value={f.unit} onChange={e => set('unit', e.target.value)}>
        {myUnit ? <option value={myUnit}>{myUnit}</option> : <><option value="Natal">Natal</option><option value="Caruaru">Caruaru</option></>}</select></div>
      <div><label className={labelCls}>Perfil de acesso</label><select className={inputCls} value={f.role} onChange={e => set('role', e.target.value)}>{roleOptions}</select></div>
    </div>
    <div><label className={labelCls} htmlFor="ef-jobTitle">Função / cargo</label>
      <select id="ef-jobTitle" className={inputCls} value={f.jobTitle} onChange={e => set('jobTitle', e.target.value)}>
        <option value="">Selecione a função</option>
        {JOB_TITLES.map(j => <option key={j} value={j}>{j}</option>)}
        {f.jobTitle && !JOB_TITLES.includes(f.jobTitle) && <option value={f.jobTitle}>{f.jobTitle} (atual)</option>}
      </select></div>
  </>
  const workday = <>
    <div><label className={labelCls}>Escala</label><select className={inputCls} value={f.workSchedule} onChange={e => {
      const v = e.target.value
      // estágio: no máximo 6h; ao entrar nele com jornada maior, sugere 6h
      setF(p => ({ ...p, workSchedule: v, contractHours: v === 'estagio' && Number(p.contractHours) > 6 ? '6' : p.contractHours }))
    }}>
      {Object.entries(SCHEDULES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
    <div className="grid grid-cols-2 gap-3">
      <div><label className={labelCls}>Jornada diária</label><select className={inputCls} value={f.contractHours} onChange={e => set('contractHours', e.target.value)}>
        {SHIFTS.filter(([v]) => f.workSchedule !== 'estagio' || Number(v) <= 6).map(([v, l]) => <option key={v} value={v}>{l} por dia</option>)}
        {!SHIFTS.some(([v]) => v === f.contractHours) && <option value={f.contractHours}>{hm(Number(f.contractHours))} por dia</option>}</select></div>
      {text('hireDate', mode === 'create' ? 'Data de admissão *' : 'Data de admissão', { type: 'date', required: mode === 'create' })}
    </div>
    <p className="text-xs text-slate-500 -mt-1">{scheduleHint(f.workSchedule, Number(f.contractHours))}</p>
    {text('hourBankStart', 'Início do banco de horas', { type: 'date' })}
  </>

  const tabs = [
    <>{section('Informações básicas')}{basics}
      <div className="flex flex-col">{check('isPcd', 'Pessoa com deficiência (PcD)')}{check('isApprentice', 'Jovem aprendiz')}{check('inProbation', 'Em período de experiência')}</div>
      {section('Endereço')}
      <div className="grid grid-cols-[1fr_96px] gap-3">
        {text('cep', 'CEP', { placeholder: '00000-000', onBlur: e => lookupCep(e.target.value) })}
        <div><label className={labelCls}>UF</label><select className={inputCls} value={f.uf} onChange={e => set('uf', e.target.value)}><option value="" />{UFS.map(u => <option key={u}>{u}</option>)}</select></div>
      </div>
      {cepMsg && <p className="text-xs text-slate-500 -mt-2">{cepMsg}</p>}
      <div className="grid grid-cols-[1fr_110px] gap-3">{text('street', 'Logradouro')}{text('number', 'Número')}</div>
      <div className="grid grid-cols-2 gap-3">{text('district', 'Bairro')}{text('city', 'Cidade')}</div>
      {text('complement', 'Complemento')}
      {section('Documentos e contato')}
      {text('phone', 'Telefone (WhatsApp)', { placeholder: '(84) 99999-9999' })}
      <div className="grid grid-cols-2 gap-3">{text('rg', 'RG')}{text('cnh', 'CNH')}</div>
      <div className="grid grid-cols-2 gap-3">{text('voterId', 'Título de eleitor')}{text('pis', 'PIS/PASEP', { placeholder: '000.00000.00-0' })}</div>
    </>,
    <>{section('Empresa')}{company}
      {text('salary', 'Salário base (R$)', { inputMode: 'decimal', placeholder: '0,00' })}
    </>,
    <>{section('Jornada')}{workday}
      {mode === 'create' && <>
        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-orange-500" checked={f.hasInitialBalance} onChange={e => set('hasInitialBalance', e.target.checked)} /> Tem banco de horas inicial?
        </label>
        {f.hasInitialBalance && <div className="grid grid-cols-[120px_1fr] gap-3">
          <div><label className={labelCls}>Saldo</label><select className={inputCls} value={f.balanceSign} onChange={e => set('balanceSign', e.target.value)}><option value="+">Crédito (+)</option><option value="-">Débito (−)</option></select></div>
          {text('balanceTime', 'Horas (hh:mm)', { placeholder: '12:30', pattern: '\\d{1,4}(:\\d{1,2})?' })}
        </div>}
      </>}
    </>,
    <>{section('Dados bancários')}
      {text('bank', 'Banco', { placeholder: 'Ex.: Caixa, Nubank, Banco do Brasil' })}
      <div className="grid grid-cols-3 gap-3">
        <div><label className={labelCls}>Tipo de conta</label><select className={inputCls} value={f.accountType} onChange={e => set('accountType', e.target.value)}><option value="corrente">Corrente</option><option value="poupanca">Poupança</option><option value="salario">Salário</option></select></div>
        {text('agency', 'Agência')}{text('account', 'Conta')}
      </div>
      {text('pix', 'Chave Pix')}
    </>,
  ]

  const dirty = useMemo(() => {
    if (mode !== 'edit' || !initial) return {}
    const now = toPayload(f) as any, was = toPayload(initial) as any, out: any = {}
    for (const k of Object.keys(now)) if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) out[k] = now[k]
    return out
  }, [f, initial, mode])

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null)
    if (mode === 'create' && f.hasInitialBalance && !balanceMinutes(f)) { setFull(true); setTab(2); setMsg({ type: 'err', text: 'Informe o saldo inicial no formato hh:mm (ex.: 12:30)' }); return }
    setLoading(true)
    try {
      if (mode === 'create') {
        const p: any = toPayload(f)
        for (const k of Object.keys(p)) if (p[k] === null) delete p[k]
        await api.post('/api/users', { ...p, email: f.email.trim(), password: f.password, ...(balanceMinutes(f) ? { initialBalanceMinutes: balanceMinutes(f) } : {}) })
        setMsg({ type: 'ok', text: `${f.name} cadastrado com sucesso!` })
        setF(fresh()); setTab(0)
      } else {
        const body = { ...dirty, ...(f.password ? { password: f.password } : {}) }
        if (body.hireDate === null) delete body.hireDate // admissão não pode ficar vazia
        if (!Object.keys(body).length) { setMsg({ type: 'ok', text: 'Nada mudou.' }); return }
        await api.patch(`/api/users/${employee.id}`, body)
        setInitial({ ...f, password: '' }); set('password', '')
        setMsg({ type: 'ok', text: 'Dados atualizados com sucesso!' })
      }
      onSaved()
    } catch (err: any) {
      setMsg({ type: 'err', text: err.response?.data?.error || err.response?.data?.message || 'Erro ao salvar' })
    } finally { setLoading(false) }
  }

  return (
    <form onSubmit={submit} className="max-w-2xl flex flex-col gap-4">
      {msg && (
        <div className={clsx('flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium',
          msg.type === 'ok' ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-red-50 border border-red-200 text-red-600')}>
          {msg.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />} {msg.text}
        </div>
      )}

      {full ? <>
        <div role="tablist" className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-100 rounded-xl p-1">
          {TABS.map((t, i) => (
            <button key={t} type="button" role="tab" aria-selected={tab === i} onClick={() => setTab(i)}
              className={clsx('text-xs font-semibold rounded-lg px-2 py-2 transition-colors', tab === i ? 'bg-white text-orange-600 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
              {i + 1}. {t}
            </button>
          ))}
        </div>
        {/* todas as abas ficam montadas (só escondidas) para o navegador validar os campos obrigatórios */}
        {tabs.map((t, i) => <div key={i} data-tab={i} role="tabpanel" hidden={tab !== i} className="flex flex-col gap-3">{t}</div>)}
      </> : <div className="flex flex-col gap-3">
        {section('Informações básicas')}{basics}
        {section('Empresa')}{company}
        {section('Jornada')}{workday}
      </div>}

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
        {full && tab > 0 && <Button type="button" variant="secondary" onClick={() => setTab(tab - 1)}>← Anterior</Button>}
        {full && tab < TABS.length - 1 && <Button type="button" variant="secondary" onClick={() => setTab(tab + 1)}>Próximo →</Button>}
        <button type="button" className="text-sm font-semibold text-orange-600 hover:text-orange-700 px-2" onClick={() => { setFull(!full); setTab(0) }}>
          {full ? 'Cadastro simplificado' : 'Mostrar todos os campos'}
        </button>
        <div className="flex-1" />
        {mode === 'edit' && onInactivate && <Button type="button" variant="danger" onClick={onInactivate}><UserX size={16} /> Inativar</Button>}
        <Button type="submit" loading={loading} onClick={e => {
          // campo obrigatório numa aba escondida: abre a aba dele para o navegador mostrar o aviso
          const bad = (e.currentTarget as HTMLButtonElement).form?.querySelector(':invalid') as HTMLElement | null
          const panel = bad?.closest('[data-tab]') as HTMLElement | null
          if (bad && panel && full) { e.preventDefault(); setTab(Number(panel.dataset.tab)); setTimeout(() => (bad as HTMLInputElement).reportValidity?.(), 50) }
        }}>{mode === 'create' ? <><UserPlus size={16} /> Cadastrar funcionário</> : 'Salvar alterações'}</Button>
      </div>
    </form>
  )
}
