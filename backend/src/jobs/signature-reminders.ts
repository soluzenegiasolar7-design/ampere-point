import cron from 'node-cron'
import { teamStatus, closedMonths } from '../modules/signatures/signatures.service'
import { sendWhatsApp } from './punch-alerts'

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

// Lembra o gestor de quem ainda não assinou o espelho/holerite do mês anterior.
export async function remindPendingSignatures() {
  try {
    const [{ year, month }] = closedMonths(null, 1)
    const rows = await teamStatus(year, month)
    const pending = rows
      .map(r => ({
        r,
        what: [
          r.espelho.status === 'PENDENTE' ? 'espelho de ponto' : null,
          r.holerite.status === 'PENDENTE' || r.holerite.status === 'ATUALIZADO' ? 'holerite' : null,
        ].filter(Boolean) as string[],
      }))
      .filter(x => x.what.length)
    if (!pending.length) { console.log('[signature-reminders] todos assinaram'); return }
    const byUnit = new Map<string, string[]>()
    for (const { r, what } of pending) {
      const u = r.unit || 'Sem unidade'
      if (!byUnit.has(u)) byUnit.set(u, [])
      byUnit.get(u)!.push(`  • ${r.name}: ${what.join(' e ')}${r.signature ? '' : ' (sem assinatura cadastrada)'}`)
    }
    const msg = [
      `✍️ *Ampere Point — assinaturas pendentes de ${MONTHS[month - 1]}/${year}*`,
      '',
      ...[...byUnit.entries()].flatMap(([u, l]) => [`*${u}*`, ...l, '']),
      'Os funcionários assinam em Meus Dados → Assinaturas, no app do ponto.',
    ].join('\n')
    await sendWhatsApp(msg)
  } catch (e) {
    console.error('[signature-reminders] falha:', e)
  }
}

export function startSignatureReminders() {
  // dias 5 e 10 de cada mês, 09:00 (BRT)
  cron.schedule('0 9 5,10 * *', remindPendingSignatures, { timezone: 'America/Sao_Paulo' })
  console.log('[signature-reminders] Lembretes agendados — dias 5 e 10, 09:00 (BRT)')
}
