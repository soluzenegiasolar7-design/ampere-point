import { useEffect } from 'react'
import { LayoutDashboard, Users, BookOpen } from 'lucide-react'
import clsx from 'clsx'
import { usePainel, type Vista } from './store'
import FeriasPainel from './FeriasPainel'
import FeriasColaboradores from './FeriasColaboradores'
import FeriasColaborador from './FeriasColaborador'
import FeriasRegras from './FeriasRegras'

const ABAS: { id: Vista; label: string; icon: React.ReactNode }[] = [
  { id: 'painel', label: 'Painel', icon: <LayoutDashboard size={15} /> },
  { id: 'colaboradores', label: 'Colaboradores', icon: <Users size={15} /> },
  { id: 'regras', label: 'Regras da CLT', icon: <BookOpen size={15} /> },
]

// Aba "Férias": controle de férias CLT (períodos aquisitivos, parcelas, prazos)
export default function FeriasModule() {
  const { vista, ir, recarregar } = usePainel()
  useEffect(() => { recarregar() }, [recarregar])
  const ativa = vista === 'colaborador' ? 'colaboradores' : vista

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl p-4 space-y-4">
        <nav className="flex flex-wrap gap-1 rounded-xl bg-white border border-slate-200 p-1 w-fit" aria-label="Seções de férias">
          {ABAS.map(a => (
            <button key={a.id} onClick={() => ir(a.id)}
              className={clsx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                ativa === a.id ? 'bg-orange-600 text-white' : 'text-slate-600 hover:bg-slate-100')}>
              {a.icon}{a.label}
            </button>
          ))}
        </nav>
        {vista === 'painel' && <FeriasPainel />}
        {vista === 'colaboradores' && <FeriasColaboradores />}
        {vista === 'colaborador' && <FeriasColaborador />}
        {vista === 'regras' && <FeriasRegras />}
      </div>
    </div>
  )
}
