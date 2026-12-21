import { create } from 'zustand'
import axios from 'axios'
import { api } from '../../services/api'
import { useAuthStore } from '../../stores/auth.store'
import type { Painel } from './lib/tipos'

// Estado da aba Férias: dados do painel e a navegação interna (sem rotas)
export type Vista = 'painel' | 'colaboradores' | 'colaborador' | 'regras'

interface Estado {
  dados: Painel | null
  erro: string | null
  inativos: boolean
  vista: Vista
  colaboradorId: string | null
  filtro: string
  recarregar: () => Promise<void>
  setInativos: (v: boolean) => void
  ir: (vista: Vista, opts?: { colaboradorId?: string; filtro?: string }) => void
}

export const usePainel = create<Estado>((set, get) => ({
  dados: null,
  erro: null,
  inativos: false,
  vista: 'painel',
  colaboradorId: null,
  filtro: '',
  recarregar: async () => {
    try {
      const { data } = await api.get('/api/ferias/painel', { params: get().inativos ? { inativos: 1 } : {} })
      set({ dados: data, erro: null })
    } catch {
      set({ erro: 'Não foi possível carregar as férias. Verifique a conexão.' })
    }
  },
  setInativos: v => { set({ inativos: v }); get().recarregar() },
  ir: (vista, opts = {}) => set({ vista, colaboradorId: opts.colaboradorId ?? null, filtro: opts.filtro ?? '' }),
}))

/** ADMIN e gestor programam férias; contabilidade só consulta e marca aviso/pagamento. */
export function useEditor() {
  const role = useAuthStore(s => s.user?.role)
  return role === 'ADMIN' || role === 'MANAGER'
}

export function msgErro(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const d = err.response?.data as { error?: string; erro?: string } | undefined
    if (d?.error || d?.erro) return (d.error || d.erro)!
    if (err.response?.status === 429) return 'Muitas tentativas. Aguarde alguns minutos.'
  }
  return 'Servidor indisponível no momento. Tente novamente.'
}
