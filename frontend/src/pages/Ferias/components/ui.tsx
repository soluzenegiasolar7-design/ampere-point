import clsx from 'clsx'
import { X } from 'lucide-react'
import { useEffect, type ReactNode, type InputHTMLAttributes, type ButtonHTMLAttributes } from 'react'
import type { Tom } from '../lib/tipos'

const TONS: Record<Tom, string> = {
  red: 'bg-red-50 text-red-700 ring-red-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  gray: 'bg-slate-100 text-slate-600 ring-slate-200',
}
export function Chip({ tom, children }: { tom: Tom; children: ReactNode }) {
  return <span className={clsx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', TONS[tom])}>{children}</span>
}

export function Botao({ variante = 'sec', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: 'pri' | 'sec' | 'perigo' | 'leve' }) {
  return <button {...p} className={clsx(
    'inline-flex items-center justify-center gap-2 rounded-xl px-4 min-h-11 text-sm font-medium transition disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500',
    variante === 'pri' && 'bg-orange-600 text-white hover:bg-orange-700 shadow-sm',
    variante === 'sec' && 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50',
    variante === 'perigo' && 'bg-white text-red-600 ring-1 ring-red-200 hover:bg-red-50',
    variante === 'leve' && 'text-slate-600 hover:bg-slate-100',
    className)} />
}

export function Campo({ label, dica, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; dica?: ReactNode }) {
  return (
    <label className={clsx('grid min-w-0 gap-1 text-xs font-medium text-slate-500', className)}>
      {label}
      <input {...p} className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100" />
      {dica && <span className="font-normal text-slate-500">{dica}</span>}
    </label>
  )
}

export function Check({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={clsx('flex min-h-9 items-center gap-2 text-sm text-slate-700', disabled && 'opacity-60')}>
      <input type="checkbox" className="size-5 accent-orange-600" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function Modal({ aberto, titulo, onFechar, children, largura = 'max-w-3xl' }: { aberto: boolean; titulo: ReactNode; onFechar: () => void; children: ReactNode; largura?: string }) {
  useEffect(() => {
    if (!aberto) return
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onFechar()
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [aberto, onFechar])
  if (!aberto) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-8" onMouseDown={e => e.target === e.currentTarget && onFechar()}>
      <div className={clsx('w-full rounded-2xl bg-white shadow-2xl', largura)}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-lg font-semibold text-slate-900">{titulo}</h2>
          <button onClick={onFechar} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

export function Cartao({ titulo, acao, children, className }: { titulo?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-2xl border border-slate-200 bg-white shadow-sm', className)}>
      {titulo && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5"><h2 className="font-semibold text-slate-900">{titulo}</h2>{acao}</div>}
      {children}
    </section>
  )
}
