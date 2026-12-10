import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage } from 'pdf-lib'
import { prisma } from '../../config/database'
import { buildSheet, SheetRow } from '../punch-audits/punch-audits.analysis'
import { getUserHourBank } from '../hour-bank/hour-bank.service'

// As fontes padrão do PDF só têm o alfabeto latino (WinAnsi): acentos ok,
// mas setas, travessões longos etc. precisam virar algo equivalente.
export function pdfSafe(text: string) {
  return text
    .replace(/[−–—]/g, '-').replace(/→/g, '->').replace(/…/g, '...')
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const WEEKDAY = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const PUNCH_ORDER = ['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA'] as const
const INK = rgb(0.06, 0.09, 0.16)
const MUTED = rgb(0.39, 0.45, 0.55)
const LINE = rgb(0.85, 0.87, 0.9)

export const monthLabel = (month: number, year: number) => `${MONTHS[month - 1]} de ${year}`
const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (min: number) => `${min < 0 ? '-' : ''}${Math.floor(Math.abs(min) / 60)}h${pad(Math.abs(min) % 60)}`

function fit(font: PDFFont, text: string, size: number, maxWidth: number) {
  let t = pdfSafe(text)
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t
  while (t.length > 1 && font.widthOfTextAtSize(t + '...', size) > maxWidth) t = t.slice(0, -1)
  return t + '...'
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number) {
  const words = pdfSafe(text).split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (font.widthOfTextAtSize(next, size) > maxWidth && cur) { lines.push(cur); cur = w } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

// ───────────── Espelho de ponto do mês ─────────────

export async function buildTimesheetPdf(userId: string, year: number, month: number): Promise<Uint8Array> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, cpf: true, pis: true, unit: true, hireDate: true, contractHours: true },
  })
  if (!user) throw new Error('Funcionário não encontrado')
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const startKey = `${year}-${pad(month)}-01`
  const endKey = `${year}-${pad(month)}-${pad(lastDay)}`
  const rows: SheetRow[] = await buildSheet(userId, startKey, endKey)
  const bank = await getUserHourBank(userId, startKey, `${endKey}T23:59:59.999Z`).catch(() => null)

  const doc = await PDFDocument.create()
  doc.setTitle(pdfSafe(`Espelho de ponto ${pad(month)}/${year} - ${user.name}`))
  doc.setAuthor('Ampere Point')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([595.28, 841.89])
  const M = 36
  let y = 841.89 - M

  const text = (p: PDFPage, s: string, x: number, yy: number, size = 8, f = font, color = INK) =>
    p.drawText(pdfSafe(s), { x, y: yy, size, font: f, color })

  text(page, 'Ampere Soluções em Energia Solar', M, y - 2, 9, bold, MUTED)
  y -= 22
  text(page, `Espelho de ponto — ${monthLabel(month, year)}`, M, y, 15, bold)
  y -= 22
  const info: [string, string][] = [
    ['Colaborador(a)', user.name],
    ['CPF', user.cpf || '—'],
    ['PIS', user.pis || '—'],
    ['Unidade', user.unit || '—'],
    ['Admissão', user.hireDate ? user.hireDate.toISOString().slice(0, 10).split('-').reverse().join('/') : '—'],
    ['Jornada', `${user.contractHours ?? 8}h por dia`],
  ]
  info.forEach(([k, v], i) => {
    const col = i % 3, row = Math.floor(i / 3)
    const x = M + col * 175, yy = y - row * 24
    text(page, k, x, yy, 7, font, MUTED)
    text(page, fit(font, v, 9, 170), x, yy - 10, 9, bold)
  })
  y -= 58

  // tabela
  const cols = [
    { title: 'Data', w: 40 }, { title: 'Dia', w: 26 }, { title: 'Entrada', w: 46 }, { title: 'Saída alm.', w: 50 },
    { title: 'Retorno', w: 46 }, { title: 'Saída', w: 46 }, { title: 'Horas', w: 40 },
  ]
  const obsX = M + cols.reduce((a, c) => a + c.w, 0)
  const obsW = 595.28 - M - obsX
  const rowH = Math.min(15, (y - 150) / (rows.length + 1))
  page.drawRectangle({ x: M, y: y - rowH + 3, width: 595.28 - 2 * M, height: rowH, color: rgb(0.95, 0.96, 0.97) })
  let x = M + 3
  for (const c of cols) { text(page, c.title, x, y - rowH + 7, 7.5, bold, MUTED); x += c.w }
  text(page, 'Observações', obsX + 3, y - rowH + 7, 7.5, bold, MUTED)
  y -= rowH

  let total = 0
  let anyAdjusted = false
  for (const r of rows) {
    const [yy, mm, dd] = r.date.split('-')
    const grey = r.kind === 'fim_de_semana' || r.kind === 'feriado'
    const color = r.kind === 'sem_ponto' ? rgb(0.75, 0.1, 0.1) : grey ? MUTED : INK
    x = M + 3
    const cells = [
      `${dd}/${mm}`, WEEKDAY[r.weekday],
      ...PUNCH_ORDER.map(t => {
        const p = r.punches[t]
        if (!p) return ''
        if (p.adjusted) anyAdjusted = true
        return `${p.time}${p.adjusted ? '*' : ''}`
      }),
      r.workedMinutes != null ? hhmm(r.workedMinutes) : '',
    ]
    cells.forEach((c, i) => { text(page, c, x, y - rowH + 7, 8, font, color); x += cols[i].w })
    const extras = r.extraPunches.length ? [`+${r.extraPunches.length} batida(s)`] : []
    text(page, fit(font, [...r.notes, ...extras].join(' · '), 7.5, obsW - 6), obsX + 3, y - rowH + 7, 7.5, font, color)
    page.drawLine({ start: { x: M, y: y - rowH + 3 }, end: { x: 595.28 - M, y: y - rowH + 3 }, thickness: 0.4, color: LINE })
    if (r.workedMinutes) total += r.workedMinutes
    y -= rowH
    void yy
  }

  y -= 14
  text(page, `Total trabalhado no mês: ${hhmm(total)}`, M, y, 9, bold)
  if (bank) text(page, `Saldo do banco de horas no mês: ${bank.balanceMinutes >= 0 ? '+' : ''}${hhmm(bank.balanceMinutes)}`, M + 230, y, 9, bold)
  y -= 14
  if (anyAdjusted) { text(page, '* Horário lançado ou alterado por solicitação de ajuste aprovada.', M, y, 7.5, font, MUTED); y -= 11 }
  text(page, `Gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Recife' })} pelo Ampere Point.`, M, y, 7.5, font, MUTED)

  return doc.save()
}

// ───────────── Carimbo de assinatura ─────────────

export interface StampInfo {
  documentLabel: string
  name: string
  cpf: string | null
  unit: string | null
  signedAt: Date
  ip: string | null
  userAgent: string | null
  hash: string
  code: string
  signaturePng: Uint8Array
  selfie: Uint8Array
  location: { latitude: number; longitude: number; accuracy: number | null; address: string | null }
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50

export async function stampSignedPdf(original: Uint8Array, s: StampInfo): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const when = s.signedAt.toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  // rodapé em todas as páginas do documento original
  const footer = pdfSafe(`Assinado eletronicamente por ${s.name} em ${when} (horário de Brasília) · código ${s.code} · registro na última página`)
  for (const p of doc.getPages()) {
    const { width } = p.getSize()
    const size = Math.min(6.5, (width - 24) / font.widthOfTextAtSize(footer, 1))
    p.drawText(footer, { x: 12, y: 8, size, font, color: rgb(0.2, 0.3, 0.55) })
  }

  // página de registro
  const page = doc.addPage([595.28, 841.89])
  const M = 48
  let y = 841.89 - M
  const t = (str: string, x: number, size = 10, f = font, color = INK) => page.drawText(pdfSafe(str), { x, y, size, font: f, color })
  t('Registro de assinatura eletrônica', M, 16, bold); y -= 26
  t(s.documentLabel, M, 11, font, MUTED); y -= 34

  const sig = await doc.embedPng(s.signaturePng)
  const sigScale = Math.min(300 / sig.width, 100 / sig.height)
  page.drawText('Assinatura', { x: M, y, size: 8, font, color: MUTED })
  page.drawImage(sig, { x: M, y: y - 8 - sig.height * sigScale, width: sig.width * sigScale, height: sig.height * sigScale })
  page.drawLine({ start: { x: M, y: y - 114 }, end: { x: M + 300, y: y - 114 }, thickness: 0.6, color: MUTED })
  page.drawText(pdfSafe(s.name), { x: M, y: y - 126, size: 9, font: bold, color: INK })

  const selfie = isJpeg(s.selfie) ? await doc.embedJpg(s.selfie) : isPng(s.selfie) ? await doc.embedPng(s.selfie) : null
  if (selfie) {
    const sc = Math.min(140 / selfie.width, 140 / selfie.height)
    page.drawText('Selfie de confirmação', { x: 595.28 - M - 140, y, size: 8, font, color: MUTED })
    page.drawImage(selfie, { x: 595.28 - M - 140, y: y - 8 - selfie.height * sc, width: selfie.width * sc, height: selfie.height * sc })
  }
  y -= 170

  const rows: [string, string][] = [
    ['Signatário', s.name],
    ['CPF', s.cpf || '—'],
    ['Unidade', s.unit || '—'],
    ['Data e hora', `${when} (horário de Brasília)`],
    ['Local da assinatura', s.location.address || 'Endereço não identificado pelo mapa'],
    ['Coordenadas (GPS do celular)', `${s.location.latitude.toFixed(6)}, ${s.location.longitude.toFixed(6)}${s.location.accuracy != null ? ` (precisão de ${Math.round(s.location.accuracy)} m)` : ''}`],
    ['Endereço IP', s.ip || '—'],
    ['Aparelho', s.userAgent || '—'],
    ['Código de verificação', s.code],
    ['Hash SHA-256 do documento original', s.hash],
  ]
  for (const [k, v] of rows) {
    t(k, M, 8, font, MUTED); y -= 12
    for (const line of wrap(font, v, 9.5, 595.28 - 2 * M)) { t(line, M, 9.5, k.startsWith('Hash') || k.startsWith('Código') ? bold : font); y -= 12 }
    y -= 6
  }
  y -= 8
  const decl = 'O(a) colaborador(a) identificado(a) acima declara que conferiu este documento e o assinou eletronicamente, ' +
    'com seu acesso pessoal ao Ampere Point, confirmação por selfie e registro da localização do celular no momento da assinatura (assinatura eletrônica, Lei nº 14.063/2020). ' +
    'O hash SHA-256 identifica o documento apresentado ao colaborador, e o código de verificação permite confirmar esta assinatura no Ampere Point.'
  for (const line of wrap(font, decl, 9, 595.28 - 2 * M)) { t(line, M, 9, font, MUTED); y -= 12 }

  return doc.save()
}
