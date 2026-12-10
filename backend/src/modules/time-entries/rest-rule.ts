import { prisma } from '../../config/database'
import { AppError } from '../../shared/errors/AppError'
import { logActivity } from '../activities/activities.service'
import { sendWhatsApp } from '../../jobs/punch-alerts'

// Interjornada (CLT art. 66): mínimo de 11h de descanso entre a saída de uma
// jornada e a entrada da seguinte.
export const MIN_REST_MINUTES = 11 * 60
const TZ = 'America/Recife'

const hm = (d: Date) => d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dm = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })

// Última saída e a partir de quando a próxima entrada fica liberada.
// null = nenhuma saída registrada ainda.
export async function restStatus(userId: string, now = new Date()) {
  const last = await prisma.timeEntry.findFirst({
    where: { userId, type: 'SAIDA', timestamp: { lte: now } },
    orderBy: { timestamp: 'desc' },
    select: { id: true, timestamp: true },
  })
  if (!last) return null
  const earliestReturn = new Date(last.timestamp.getTime() + MIN_REST_MINUTES * 60000)
  return { exitId: last.id, lastExit: last.timestamp, earliestReturn, blocked: now < earliestReturn }
}

// Chamado antes de gravar uma ENTRADA. Se o descanso ainda não completou 11h,
// recusa o ponto e avisa o gestor (uma vez por período de descanso).
export async function assertRestCompleted(userId: string, now = new Date()) {
  const s = await restStatus(userId, now)
  if (!s?.blocked) return

  const restMin = Math.floor((now.getTime() - s.lastExit.getTime()) / 60000)
  const rested = `${Math.floor(restMin / 60)}h${String(restMin % 60).padStart(2, '0')}`
  try {
    const already = await prisma.activityLog.findFirst({
      where: { targetUserId: userId, action: 'ENTRADA_BLOQUEADA_DESCANSO', entityId: s.exitId },
      select: { id: true },
    })
    if (!already) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, unit: true } })
      await logActivity({
        actorId: userId, targetUserId: userId, category: 'PONTO', action: 'ENTRADA_BLOQUEADA_DESCANSO', entityId: s.exitId,
        summary: `Tentou bater a Entrada às ${hm(now)} de ${dm(now)} com ${rested} de descanso (saída ${dm(s.lastExit)} às ${hm(s.lastExit)}) — bloqueado, liberado a partir de ${hm(s.earliestReturn)}`,
      })
      sendWhatsApp([
        '⚠️ *Ampere Point — descanso entre jornadas*',
        '',
        `${user?.name ?? 'Funcionário'}${user?.unit ? ` (${user.unit})` : ''} tentou bater a *entrada* às ${hm(now)} com apenas *${rested}* de descanso.`,
        `Saída anterior: ${dm(s.lastExit)} às ${hm(s.lastExit)}.`,
        `O ponto foi bloqueado. Entrada liberada a partir de *${dm(s.earliestReturn)} às ${hm(s.earliestReturn)}* (mínimo de 11h, CLT art. 66).`,
      ].join('\n')).catch(e => console.error('[rest-rule] falha no WhatsApp:', e))
    }
  } catch (e) {
    console.error('[rest-rule] falha ao registrar/avisar bloqueio:', e)
  }

  throw new AppError(
    `Descanso mínimo de 11h entre jornadas: sua última saída foi ${dm(s.lastExit)} às ${hm(s.lastExit)}. Entrada liberada a partir de ${dm(s.earliestReturn)} às ${hm(s.earliestReturn)}. Seu gestor foi avisado.`,
    409,
  )
}
