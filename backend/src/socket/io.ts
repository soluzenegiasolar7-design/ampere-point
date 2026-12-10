import { Server } from 'socket.io'
import { prisma } from '../config/database'

let _io: Server | null = null

export function setIo(io: Server) { _io = io }
export function getIo() { return _io }

// Salas do rastreamento: admin (e gestor sem unidade) em "tracking:all";
// gestor com unidade só em "tracking:unit:<unidade>".
export const TRACK_ALL = 'tracking:all'
export const trackUnitRoom = (unit: string) => `tracking:unit:${unit}`

// unidade de cada funcionário, em cache curto (GPS chega a cada poucos segundos)
const unitCache = new Map<string, { unit: string | null; at: number }>()
async function unitOf(userId: string) {
  const c = unitCache.get(userId)
  if (c && Date.now() - c.at < 5 * 60000) return c.unit
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { unit: true } })
  unitCache.set(userId, { unit: u?.unit ?? null, at: Date.now() })
  return u?.unit ?? null
}

// envia um evento de rastreamento só para quem pode ver esse funcionário
export async function emitTracking(userId: string, event: string, payload: unknown) {
  const io = _io
  if (!io) return
  try {
    const unit = await unitOf(userId)
    const target = unit ? io.to(TRACK_ALL).to(trackUnitRoom(unit)) : io.to(TRACK_ALL)
    target.emit(event, payload)
  } catch (e) {
    console.error('[socket] falha ao enviar rastreamento:', e)
  }
}
