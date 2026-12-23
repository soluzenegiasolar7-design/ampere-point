import { useEffect, useState } from 'react'
import { Download, Share, X } from 'lucide-react'

// Convite para instalar o Ampere Point como app na tela inicial do celular ou do computador.
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const DISMISS_KEY = 'ampere-install-dismissed'
const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export default function InstallApp() {
  const [prompt, setPrompt] = useState<PromptEvent | null>(null)
  const [hidden, setHidden] = useState(() => isStandalone() || localStorage.getItem(DISMISS_KEY) === '1')
  const ios = isIos()

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setPrompt(e as PromptEvent) }
    const onInstalled = () => setHidden(true)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (hidden || (!prompt && !ios)) return null

  const dismiss = () => { localStorage.setItem(DISMISS_KEY, '1'); setHidden(true) }
  const install = async () => {
    if (!prompt) return
    await prompt.prompt()
    const { outcome } = await prompt.userChoice
    if (outcome === 'accepted') setHidden(true)
    setPrompt(null)
  }

  return (
    <div className="mt-4 rounded-2xl bg-white border border-orange-200 shadow-sm p-4 flex gap-3 items-start">
      <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="w-11 h-11 rounded-xl border border-slate-200" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-800">Instale o Ampere Point</p>
        {prompt ? (
          <>
            <p className="text-xs text-slate-500 mt-0.5">Abra direto pelo ícone, em tela cheia, como um aplicativo.</p>
            <button onClick={install}
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold px-3 py-2">
              <Download size={16} /> Instalar app
            </button>
          </>
        ) : (
          <p className="text-xs text-slate-500 mt-0.5">
            No Safari, toque em <Share size={13} className="inline -mt-0.5" /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.
          </p>
        )}
      </div>
      <button onClick={dismiss} aria-label="Fechar" className="text-slate-400 hover:text-slate-600 p-1">
        <X size={16} />
      </button>
    </div>
  )
}
