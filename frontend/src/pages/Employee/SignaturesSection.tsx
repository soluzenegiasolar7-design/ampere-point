import { useCallback, useEffect, useRef, useState } from 'react'
import { PenLine, ChevronDown, Camera, CheckCircle2, AlertCircle, FileText, Download, X, RefreshCw, Sparkles, MapPin } from 'lucide-react'
import { api, photoUrl } from '../../services/api'
import { useCamera } from '../../hooks/useCamera'
import { detectSignatures, downscaleJpeg } from '../../utils/signatureDetect'
import type { SignatureCandidate } from '../../utils/signatureDetect'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'

interface Doc {
  kind: 'HOLERITE' | 'ESPELHO_PONTO'; month: number; year: number; label: string
  status: 'PENDENTE' | 'ASSINADO' | 'ATUALIZADO'
  signed: { id: string; signedAt: string; code: string } | null
}
interface SigMeta { id: string; createdAt: string }

const errMsg = (e: any, fallback: string) => e?.response?.data?.error || e?.response?.data?.message || fallback

export default function SignaturesSection() {
  const [open, setOpen] = useState(false)
  const [sig, setSig] = useState<SigMeta | null>(null)
  const [docs, setDocs] = useState<Doc[]>([])
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // cadastro
  const fileRef = useRef<HTMLInputElement>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [processing, setProcessing] = useState(false)
  const [candidates, setCandidates] = useState<SignatureCandidate[]>([])
  const [best, setBest] = useState(0)
  const [chosen, setChosen] = useState(0)
  const [saving, setSaving] = useState(false)

  // assinatura de documento
  const [signing, setSigning] = useState<Doc | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [cameraOn, setCameraOn] = useState(false)
  const [sending, setSending] = useState(false)
  // local da assinatura (vai impresso no PDF)
  const [pos, setPos] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null)
  const [posError, setPosError] = useState('')
  const cam = useCamera('user')

  const load = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([api.get('/api/signatures/my/signature'), api.get('/api/signatures/my/documents')])
      setSig(s.data.signature)
      setDocs(d.data)
    } catch { /* a seção só fica vazia */ } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const pending = docs.filter(d => d.status !== 'ASSINADO').length

  function resetSetup() {
    candidates.forEach(c => URL.revokeObjectURL(c.previewUrl))
    setCandidates([]); setSourceFile(null); setSetupOpen(false); setProcessing(false)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setMsg(null); setProcessing(true); setSourceFile(file)
    candidates.forEach(c => URL.revokeObjectURL(c.previewUrl))
    setCandidates([])
    try {
      const r = await detectSignatures(file)
      if (r.candidates.length === 0) {
        setMsg({ ok: false, text: 'Não encontramos assinaturas na foto. Use papel branco, caneta preta ou azul, boa luz, e enquadre só o papel.' })
      } else {
        setCandidates(r.candidates); setBest(r.best); setChosen(r.best)
        if (r.candidates.length < 3) setMsg({ ok: false, text: `Encontramos ${r.candidates.length} assinatura(s), não 3. Você pode usar uma delas ou tirar outra foto.` })
      }
    } catch {
      setMsg({ ok: false, text: 'Não foi possível ler a foto. Tente outra.' })
    } finally {
      setProcessing(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function saveSignature() {
    if (!sourceFile || !candidates[chosen]) return
    setSaving(true); setMsg(null)
    try {
      const form = new FormData()
      form.append('image', candidates[chosen].blob, 'assinatura.png')
      form.append('source', await downscaleJpeg(sourceFile), 'papel.jpg')
      form.append('candidates', String(candidates.length))
      form.append('chosenIndex', String(chosen))
      form.append('autoChosen', String(chosen === best))
      await api.post('/api/signatures/my/signature', form)
      resetSetup()
      setMsg({ ok: true, text: 'Assinatura cadastrada! Agora você já pode assinar seus documentos.' })
      await load()
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e, 'Erro ao salvar a assinatura') })
    } finally { setSaving(false) }
  }

  function startSign(d: Doc) {
    setMsg(null); setReviewed(false); setCameraOn(false); setSigning(d)
  }
  function closeSign() {
    cam.stop(); setCameraOn(false); setSigning(null)
  }
  function locate() {
    setPos(null); setPosError('')
    if (!navigator.geolocation) { setPosError('Este aparelho não informa a localização.'); return }
    navigator.geolocation.getCurrentPosition(
      p => setPos({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => setPosError('Não foi possível obter sua localização. Ative o GPS e permita o acesso à localização.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  }
  async function openCamera() {
    setCameraOn(true)
    locate()
    await cam.start()
  }
  async function captureAndSign() {
    if (!signing) return
    setSending(true)
    try {
      const selfie = await cam.capture()
      if (!selfie) throw new Error('Não foi possível capturar a selfie. Tente de novo.')
      if (!pos) throw new Error('Aguarde a localização ser obtida.')
      const form = new FormData()
      form.append('selfie', selfie, 'selfie.jpg')
      form.append('latitude', String(pos.latitude))
      form.append('longitude', String(pos.longitude))
      form.append('accuracy', String(pos.accuracy))
      const r = await api.post(`/api/signatures/my/documents/${signing.kind}/${signing.year}/${signing.month}/sign`, form)
      const label = signing.label
      closeSign()
      setMsg({ ok: true, text: `${label} assinado. Código ${r.data.code}.` })
      await load()
    } catch (e: any) {
      setMsg({ ok: false, text: e?.response ? errMsg(e, 'Erro ao assinar') : e.message || 'Erro ao assinar' })
    } finally { setSending(false) }
  }

  const statusBadge = (d: Doc) =>
    d.status === 'ASSINADO' ? <Badge variant="success">Assinado</Badge>
      : d.status === 'ATUALIZADO' ? <Badge variant="warning">Atualizado — assinar de novo</Badge>
        : <Badge variant="warning">Pendente</Badge>

  return (
    <Card className="p-4">
      <button onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <PenLine size={15} className="text-orange-600" /> Assinaturas
          {!loading && (!sig ? <Badge variant="warning">Cadastrar</Badge> : pending > 0 ? <Badge variant="warning">{pending} pendente(s)</Badge> : null)}
        </span>
        <ChevronDown size={16} className={`text-slate-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="mt-4 space-y-5">
          {msg && (
            <div className={`flex items-start gap-2 text-sm rounded-xl px-3 py-2 border ${msg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-600'}`}>
              {msg.ok ? <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> : <AlertCircle size={16} className="shrink-0 mt-0.5" />}
              <span>{msg.text}</span>
            </div>
          )}

          {loading ? <div className="flex justify-center py-4"><Spinner className="text-orange-600" /></div> : (
            <>
              {/* ── Minha assinatura ── */}
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Minha assinatura</p>
                {sig && !setupOpen ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <img src={`${photoUrl('/api/signatures/my/signature/image')}&v=${sig.id}`} alt="Sua assinatura" className="max-h-20 mx-auto" />
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-xs text-slate-500">Cadastrada em {new Date(sig.createdAt).toLocaleDateString('pt-BR')}</span>
                      <button onClick={() => { setMsg(null); setSetupOpen(true) }} className="text-xs text-orange-600 font-medium inline-flex items-center gap-1">
                        <RefreshCw size={12} /> Refazer
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3 space-y-3">
                    <ol className="text-sm text-slate-700 list-decimal pl-5 space-y-1">
                      <li>Pegue uma <b>folha branca lisa</b> (sem pauta, sem espiral de caderno) e uma <b>caneta preta ou azul</b>.</li>
                      <li>Assine <b>3 vezes, uma embaixo da outra</b>, com espaço entre elas.</li>
                      <li>Tire uma foto só do papel, com boa luz e sem sombra.</li>
                    </ol>
                    <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => onPhoto(e.target.files?.[0])} />

                    {processing ? (
                      <div className="flex items-center gap-2 text-sm text-slate-600"><Spinner size="sm" className="text-orange-600" /> Lendo as assinaturas...</div>
                    ) : candidates.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs text-slate-600">Escolhemos a mais nítida. Toque em outra se preferir:</p>
                        {candidates.map((c, i) => (
                          <button key={i} onClick={() => setChosen(i)}
                            className={`w-full rounded-xl border-2 bg-white p-2 relative ${chosen === i ? 'border-orange-500' : 'border-slate-200'}`}>
                            <img src={c.previewUrl} alt={`Assinatura ${i + 1}`} className="max-h-16 mx-auto" />
                            {i === best && (
                              <span className="absolute top-1 right-1 text-[10px] font-semibold bg-emerald-100 text-emerald-700 rounded-full px-2 py-0.5 inline-flex items-center gap-1">
                                <Sparkles size={10} /> Mais nítida
                              </span>
                            )}
                          </button>
                        ))}
                        <div className="flex gap-2 pt-1">
                          <Button size="sm" onClick={saveSignature} loading={saving}><CheckCircle2 size={14} /> Usar esta assinatura</Button>
                          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><Camera size={14} /> Outra foto</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => fileRef.current?.click()}><Camera size={14} /> Fotografar o papel</Button>
                        {sig && <Button size="sm" variant="ghost" onClick={resetSetup}>Cancelar</Button>}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ── Documentos do mês ── */}
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Documentos para assinar</p>
                {docs.length === 0 ? <p className="text-sm text-slate-500">Nenhum documento por enquanto.</p> : (
                  <div className="space-y-2">
                    {docs.map(d => (
                      <div key={`${d.kind}-${d.year}-${d.month}`} className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5"><FileText size={14} className="text-slate-500 shrink-0" />{d.label}</p>
                          {statusBadge(d)}
                        </div>
                        {d.signed && d.status === 'ASSINADO' && (
                          <p className="text-xs text-slate-500 mt-1">Assinado em {new Date(d.signed.signedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · código {d.signed.code}</p>
                        )}
                        <div className="flex flex-wrap gap-2 mt-2">
                          {d.status === 'ASSINADO' && d.signed ? (
                            <a href={photoUrl(`/api/signatures/documents/${d.signed.id}/pdf`)} target="_blank" rel="noreferrer"
                              className="text-xs font-medium text-orange-600 inline-flex items-center gap-1"><Download size={13} /> Baixar assinado</a>
                          ) : (
                            <>
                              <a href={photoUrl(`/api/signatures/my/documents/${d.kind}/${d.year}/${d.month}/original`)} target="_blank" rel="noreferrer"
                                className="text-xs font-medium text-slate-700 inline-flex items-center gap-1 border border-slate-300 rounded-lg px-2.5 py-1.5"><FileText size={13} /> Ver documento</a>
                              <Button size="sm" disabled={!sig} onClick={() => startSign(d)}><PenLine size={13} /> Assinar</Button>
                            </>
                          )}
                        </div>
                        {!sig && d.status !== 'ASSINADO' && <p className="text-xs text-slate-500 mt-1">Cadastre sua assinatura acima para assinar.</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Confirmar + selfie ── */}
      {signing && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center">
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-4 space-y-3 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-900">Assinar {signing.label.toLowerCase()}</p>
              <button onClick={closeSign} className="p-1 text-slate-500"><X size={18} /></button>
            </div>
            {!cameraOn ? (
              <>
                <a href={photoUrl(`/api/signatures/my/documents/${signing.kind}/${signing.year}/${signing.month}/original`)} target="_blank" rel="noreferrer"
                  className="flex items-center gap-2 text-sm text-orange-600 font-medium"><FileText size={15} /> Abrir e conferir o documento</a>
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} className="mt-1" />
                  <span>Conferi o documento e autorizo a aplicação da minha assinatura cadastrada.</span>
                </label>
                <p className="text-xs text-slate-500">Para confirmar que é você, o sistema vai tirar uma selfie e registrar o local da assinatura (GPS).</p>
                <Button className="w-full" disabled={!reviewed} onClick={openCamera}><Camera size={15} /> Continuar com selfie</Button>
              </>
            ) : (
              <>
                <div className="relative rounded-xl overflow-hidden bg-black aspect-[3/4]">
                  <video ref={cam.videoRef} playsInline muted className="w-full h-full object-cover scale-x-[-1]" />
                  {!cam.ready && !cam.error && <div className="absolute inset-0 flex items-center justify-center"><Spinner className="text-white" /></div>}
                </div>
                <canvas ref={cam.canvasRef} className="hidden" />
                {cam.error && <p className="text-sm text-red-600">{cam.error}</p>}
                <div className={`flex items-center gap-2 text-xs rounded-lg px-3 py-2 ${pos ? 'bg-emerald-50 text-emerald-700' : posError ? 'bg-red-50 text-red-600' : 'bg-slate-50 text-slate-600'}`}>
                  {pos ? <MapPin size={14} /> : posError ? <AlertCircle size={14} /> : <Spinner size="sm" className="text-slate-500" />}
                  <span className="flex-1">{pos ? `Localização obtida (precisão de ${Math.round(pos.accuracy)} m)` : posError || 'Obtendo sua localização...'}</span>
                  {posError && <button onClick={locate} className="font-semibold underline">Tentar de novo</button>}
                </div>
                <Button className="w-full" disabled={!cam.ready || !pos} loading={sending} onClick={captureAndSign}><PenLine size={15} /> Tirar selfie e assinar</Button>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}
