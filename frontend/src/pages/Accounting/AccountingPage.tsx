import { useNavigate } from 'react-router-dom'
import { LogOut, Palmtree } from 'lucide-react'
import { useAuthStore } from '../../stores/auth.store'
import FeriasModule from '../Ferias/FeriasModule'

// Tela da contabilidade: só o controle de férias
export default function AccountingPage() {
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  return (
    <div className="h-screen flex flex-col bg-slate-50">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-600 text-white flex items-center justify-center"><Palmtree size={18} /></div>
          <div>
            <p className="text-sm font-bold text-slate-900">AmperePoint · Férias</p>
            <p className="text-xs text-slate-500">Contabilidade{user?.name ? ` · ${user.name}` : ''}</p>
          </div>
        </div>
        <button onClick={() => { logout(); navigate('/login', { replace: true }) }}
          className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
          <LogOut size={15} />Sair
        </button>
      </header>
      <main className="flex-1 min-h-0"><FeriasModule /></main>
    </div>
  )
}
