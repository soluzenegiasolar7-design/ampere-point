// Acha as assinaturas numa foto de papel (uma embaixo da outra, ou lado a lado),
// mede a nitidez de cada uma e devolve recortes em PNG com fundo transparente.
// Tudo roda no aparelho — só a escolhida (e a foto original) vão para o servidor.

export interface SignatureCandidate {
  previewUrl: string
  blob: Blob
  score: number
  sharpness: number
  contrast: number
}

interface Box { x0: number; y0: number; x1: number; y1: number; ink: number }

const MAX_SIDE = 1600

async function loadImage(file: Blob) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return img
    } finally { URL.revokeObjectURL(url) }
  }
}

export async function downscaleJpeg(file: Blob, maxSide = MAX_SIDE, quality = 0.85): Promise<Blob> {
  const img = await loadImage(file)
  const s = Math.min(1, maxSide / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('jpeg'))), 'image/jpeg', quality))
}

function inkMask(gray: Uint8ClampedArray, w: number, h: number) {
  // limiar adaptativo: tinta = mais escuro que a média da vizinhança (tolera sombra no papel)
  const integ = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x]
      integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 40))
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1)
      const sum = integ[yb * (w + 1) + xb] - integ[ya * (w + 1) + xb] - integ[yb * (w + 1) + xa] + integ[ya * (w + 1) + xa]
      const mean = sum / ((yb - ya) * (xb - xa))
      const g = gray[y * w + x]
      if (g < mean - Math.max(14, mean * 0.1) && g < 190) mask[y * w + x] = 1
    }
  }
  return mask
}

// Remove o que não pode ser assinatura: a moldura escura da mesa/borda do papel
// (mancha que cobre quase a foto toda ou encosta na beirada) e pontinhos de sujeira.
function cleanMask(mask: Uint8Array, w: number, h: number) {
  const label = new Int32Array(w * h).fill(-1)
  const stack = new Int32Array(w * h)
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || label[start] !== -1) continue
    let top = 0, n = 0
    let x0 = w, x1 = 0, y0 = h, y1 = 0
    stack[top++] = start; label[start] = start
    const members: number[] = []
    while (top) {
      const i = stack[--top]; members.push(i); n++
      const x = i % w, y = (i / w) | 0
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      for (const j of nb) if (j >= 0 && mask[j] && label[j] === -1) { label[j] = start; stack[top++] = j }
    }
    const touchesEdge = x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1
    const huge = (y1 - y0) > h * 0.45 || (x1 - x0) > w * 0.92
    if (n < 12 || touchesEdge || huge) for (const i of members) mask[i] = 0
  }
}

// Padrão repetitivo ao longo da faixa (vários blocos de tinta do mesmo tamanho com
// espaços iguais entre eles) é espiral/picote, não assinatura — assinatura tem poucos
// blocos e de tamanhos diferentes.
function periodic(cross: Uint32Array, lo: number, hi: number) {
  const runs: number[] = [], gaps: number[] = []
  let i = lo
  while (i <= hi) {
    let j = i
    if (cross[i] > 0) { while (j <= hi && cross[j] > 0) j++; runs.push(j - i) }
    else { while (j <= hi && cross[j] === 0) j++; if (j - i >= 2) gaps.push(j - i) }
    i = j
  }
  if (runs.length < 7 || gaps.length < 6) return false
  const cv = (a: number[]) => {
    const m = a.reduce((x, y) => x + y, 0) / a.length
    return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) / (m || 1)
  }
  return cv(runs) < 0.45 && cv(gaps) < 0.5
}

// divide em faixas pela projeção num eixo (linhas = assinaturas empilhadas; colunas = lado a lado)
function bands(mask: Uint8Array, w: number, h: number, horizontal: boolean): Box[] {
  const len = horizontal ? h : w, other = horizontal ? w : h
  const prof = new Uint32Array(len)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) prof[horizontal ? y : x]++
  const minRow = Math.max(2, other * 0.003)
  const gap = Math.max(4, Math.round(len * 0.025))
  const out: [number, number][] = []
  let start = -1, last = -1
  for (let i = 0; i < len; i++) {
    if (prof[i] >= minRow) {
      if (start < 0) start = i
      else if (i - last > gap) { out.push([start, last]); start = i }
      last = i
    }
  }
  if (start >= 0) out.push([start, last])

  const boxes: Box[] = []
  for (const [a, b] of out) {
    if (b - a < len * 0.012) continue
    // dentro da faixa, recorta pelo miolo da tinta (1%–99%) para ignorar sujeira nas bordas
    const cross = new Uint32Array(other)
    let ink = 0
    for (let i = a; i <= b; i++) for (let j = 0; j < other; j++) {
      const v = horizontal ? mask[i * w + j] : mask[j * w + i]
      if (v) { cross[j]++; ink++ }
    }
    if (!ink) continue
    let acc = 0, lo = 0, hi = other - 1
    for (let j = 0; j < other; j++) { acc += cross[j]; if (acc >= ink * 0.01) { lo = j; break } }
    acc = 0
    for (let j = other - 1; j >= 0; j--) { acc += cross[j]; if (acc >= ink * 0.01) { hi = j; break } }
    const box = horizontal ? { x0: lo, x1: hi, y0: a, y1: b, ink } : { x0: a, x1: b, y0: lo, y1: hi, ink }
    const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1
    const density = ink / (bw * bh)
    if (bw < w * 0.1 || bh < 6) continue                // pequeno demais
    if (bh > h * 0.5 && bw > w * 0.8) continue          // página inteira / sombra grande
    if (density < 0.008 || density > 0.4) continue      // vazio ou mancha sólida
    if (periodic(cross, lo, hi)) continue               // espiral de caderno, picote, serrilhado
    boxes.push(box)
  }
  return boxes
}

function measure(gray: Uint8ClampedArray, mask: Uint8Array, w: number, b: Box) {
  let n = 0, sum = 0, sum2 = 0, inkSum = 0, inkN = 0, bgSum = 0, bgN = 0
  for (let y = Math.max(1, b.y0); y <= b.y1 - 1; y++) for (let x = Math.max(1, b.x0); x <= b.x1 - 1; x++) {
    const i = y * w + x
    const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]
    // nitidez medida só perto da tinta (o papel liso não conta)
    if (mask[i] || mask[i - 1] || mask[i + 1] || mask[i - w] || mask[i + w]) { n++; sum += lap; sum2 += lap * lap }
    if (mask[i]) { inkSum += gray[i]; inkN++ } else { bgSum += gray[i]; bgN++ }
  }
  const variance = n ? sum2 / n - (sum / n) ** 2 : 0
  const contrast = bgN && inkN ? bgSum / bgN - inkSum / inkN : 0
  return { sharpness: Math.sqrt(Math.max(0, variance)), contrast, inkLevel: inkN ? inkSum / inkN : 0, bgLevel: bgN ? bgSum / bgN : 255 }
}

async function cutout(gray: Uint8ClampedArray, w: number, h: number, b: Box, inkLevel: number, bgLevel: number) {
  const pad = 14
  const x0 = Math.max(0, b.x0 - pad), y0 = Math.max(0, b.y0 - pad)
  const x1 = Math.min(w - 1, b.x1 + pad), y1 = Math.min(h - 1, b.y1 + pad)
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1
  const c = document.createElement('canvas'); c.width = cw; c.height = ch
  const ctx = c.getContext('2d')!
  const out = ctx.createImageData(cw, ch)
  const span = Math.max(20, bgLevel - inkLevel)
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const g = gray[(y + y0) * w + (x + x0)]
    let a = (bgLevel - 8 - g) / span
    a = a < 0.12 ? 0 : Math.min(1, a * 1.25)
    const o = (y * cw + x) * 4
    out.data[o] = 15; out.data[o + 1] = 23; out.data[o + 2] = 42; out.data[o + 3] = Math.round(a * 255)
  }
  ctx.putImageData(out, 0, 0)
  // limita o tamanho final (boa para impressão no PDF, leve para enviar)
  const s = Math.min(1, 900 / cw, 300 / ch)
  let final = c
  if (s < 1) {
    final = document.createElement('canvas')
    final.width = Math.round(cw * s); final.height = Math.round(ch * s)
    final.getContext('2d')!.drawImage(c, 0, 0, final.width, final.height)
  }
  const blob = await new Promise<Blob>((res, rej) => final.toBlob(x => (x ? res(x) : rej(new Error('png'))), 'image/png'))
  return { blob, previewUrl: URL.createObjectURL(blob) }
}

export async function detectSignatures(file: Blob): Promise<{ candidates: SignatureCandidate[]; best: number }> {
  const img = await loadImage(file)
  const s = Math.min(1, MAX_SIDE / Math.max(img.width, img.height))
  const w = Math.round(img.width * s), h = Math.round(img.height * s)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, w, h)
  const px = ctx.getImageData(0, 0, w, h).data
  const gray = new Uint8ClampedArray(w * h)
  for (let i = 0; i < w * h; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000
  const mask = inkMask(gray, w, h)
  cleanMask(mask, w, h)

  let boxes = bands(mask, w, h, true)
  if (boxes.length < 2) {
    const side = bands(mask, w, h, false)
    if (side.length > boxes.length) boxes = side
  }
  // as 3 com mais tinta, na ordem em que aparecem no papel
  boxes = boxes.sort((a, b) => b.ink - a.ink).slice(0, 3).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)

  const candidates: SignatureCandidate[] = []
  for (const b of boxes) {
    const m = measure(gray, mask, w, b)
    const { blob, previewUrl } = await cutout(gray, w, h, b, m.inkLevel, m.bgLevel)
    // nitidez pesa mais; contraste baixo (caneta fraca / foto escura) derruba a nota
    const score = m.sharpness * Math.min(1, m.contrast / 90)
    candidates.push({ blob, previewUrl, score, sharpness: m.sharpness, contrast: m.contrast })
  }
  let best = 0
  candidates.forEach((cd, i) => { if (cd.score > candidates[best].score) best = i })
  return { candidates, best }
}
