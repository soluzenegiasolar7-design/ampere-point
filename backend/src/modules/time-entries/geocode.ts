import { prisma } from '../../config/database'

// Endereço a partir do GPS. O endereço fica gravado na batida: cada local é consultado uma vez só.
// Photon (komoot) primeiro; Nominatim como reserva. Os dois são gratuitos e pedem uso moderado.

const UA = 'AmperePoint/1.0 (controle de ponto)'

const fmtPhoton = (p: any): string | null => {
  const rua = p.street ? `${p.street}${p.housenumber ? ', ' + p.housenumber : ''}` : (p.name ?? null)
  const cidade = [p.city ?? p.county, p.state].filter(Boolean).join(' - ')
  const partes = [rua, p.district ?? p.locality, cidade].filter((x, i, a) => x && a.indexOf(x) === i)
  return partes.length ? partes.join(', ') : null
}

export async function reverseGeocode(lat: number, lon: number): Promise<string | null> {
  try {
    const r = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) })
    if (r.ok) { const j: any = await r.json(); const a = j.features?.[0] && fmtPhoton(j.features[0].properties); if (a) return a }
  } catch { /* tenta o outro */ }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&accept-language=pt-BR`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) })
    if (r.ok) { const j: any = await r.json(); if (j.display_name) return j.display_name }
  } catch { /* sem endereço */ }
  return null
}

const placeKey = (lat: number, lon: number) => `${lat.toFixed(3)},${lon.toFixed(3)}`
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/**
 * Preenche o endereço das batidas sem endereço. Batidas a ~100 m umas das outras usam a mesma consulta,
 * e locais já conhecidos em outras batidas são reaproveitados. Consulta no máximo `maxLookups` locais novos.
 */
export async function fillAddresses(entries: { id: string; latitude: number | null; longitude: number | null; address: string | null }[], maxLookups = 40) {
  const pending = entries.filter(e => !e.address && e.latitude != null && e.longitude != null)
  const result: Record<string, string> = {}
  if (!pending.length) return result

  const groups = new Map<string, typeof pending>()
  for (const e of pending) { const k = placeKey(e.latitude!, e.longitude!); groups.set(k, [...(groups.get(k) ?? []), e]) }

  // Reaproveita endereço já gravado em qualquer batida do mesmo local
  const known = new Map<string, string>()
  const keys = [...groups.keys()]
  if (keys.length) {
    const rows = await prisma.$queryRawUnsafe<{ k: string; address: string }[]>(
      `SELECT DISTINCT ON (k) k, address FROM (
         SELECT round(latitude::numeric,3)::text || ',' || round(longitude::numeric,3)::text AS k, address
         FROM time_entries WHERE address IS NOT NULL AND latitude IS NOT NULL) t
       WHERE k = ANY($1::text[])`, keys.map(k => k.split(',').map(n => Number(n).toFixed(3)).join(',')))
    for (const r of rows) known.set(r.k, r.address)
  }

  let lookups = 0
  for (const [k, list] of groups) {
    const nk = k.split(',').map(n => Number(n).toFixed(3)).join(',')
    let addr = known.get(nk) ?? null
    if (!addr) {
      if (lookups >= maxLookups) continue
      if (lookups++ > 0) await sleep(350)
      addr = await reverseGeocode(list[0].latitude!, list[0].longitude!)
    }
    if (!addr) continue
    await prisma.timeEntry.updateMany({ where: { id: { in: list.map(e => e.id) } }, data: { address: addr } })
    for (const e of list) result[e.id] = addr
  }
  return result
}
