import { useState, useEffect, useRef, useCallback } from 'react'

// câmera do aparelho (selfie do ponto, odômetro, selfie da assinatura)
export function useCamera(facing: 'user' | 'environment' = 'user') {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const start = useCallback(async () => {
    setError(null)
    setReady(false)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      streamRef.current = stream
      // o <video> do modal pode ainda não estar montado quando a câmera libera
      for (let i = 0; i < 50 && !videoRef.current; i++) await new Promise(r => setTimeout(r, 20))
      const video = videoRef.current
      if (!video) throw new Error('video element ausente')
      video.srcObject = stream
      // só libera o botão quando o vídeo já tem frame com dimensão real
      const markReady = () => { if (video.videoWidth > 0) setReady(true) }
      video.onloadeddata = markReady
      video.onplaying = markReady
      await video.play().catch(() => {})
      markReady()
    } catch {
      setError('Não foi possível acessar a câmera. Verifique as permissões.')
    }
  }, [facing])

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    setReady(false)
  }, [])

  // captura reduzida (máx. 960px) — upload leve mesmo em 3G/4G fraco
  const capture = useCallback(async (): Promise<Blob | null> => {
    const video = videoRef.current
    const c = canvasRef.current
    if (!video || !c) return null
    for (let i = 0; i < 20 && video.videoWidth === 0; i++) await new Promise(r => setTimeout(r, 100))
    if (video.videoWidth === 0) return null

    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
    c.width  = Math.round(video.videoWidth * scale)
    c.height = Math.round(video.videoHeight * scale)
    c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height)

    const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.8))
    if (blob && blob.size > 0) return blob
    // fallback para navegadores em que toBlob falha
    try {
      const b = await (await fetch(c.toDataURL('image/jpeg', 0.8))).blob()
      return b.size > 0 ? b : null
    } catch { return null }
  }, [])

  useEffect(() => () => { stop() }, [stop])

  return { videoRef, canvasRef, ready, error, start, stop, capture }
}
