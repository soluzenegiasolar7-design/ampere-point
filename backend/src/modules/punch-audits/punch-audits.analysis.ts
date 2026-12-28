import { AuditSeverity, PunchType } from '@prisma/client'
import { prisma } from '../../config/database'
import { partialLabel } from '../absences/absence-days'
import { holidaysForUser, HOLIDAY_LABEL, scheduleMinutes } from '../holidays/holidays.service'

// Regras da análise automática da auditoria de ponto.
// Datas "somente dia" são tratadas como string 'YYYY-MM-DD'; instantes (TimeEntry.timestamp)
// são convertidos para o dia em BRT antes de comparar.

export interface AnalyzedFinding {
  dateKey: string            // 'YYYY-MM-DD'
  type: FindingType
  severity: AuditSeverity
  description: string
  refId: string | null
}

export type FindingType =
  | 'DIA_SEM_PONTO'
  | 'BATIDAS_INCOMPLETAS'
  | 'ORDEM_INVALIDA'
  | 'SEM_SELFIE'
  | 'SEM_GPS'
  | 'GPS_IMPRECISO'
  | 'PONTO_MANUAL'
  | 'AJUSTE_APROVADO'
  | 'ALMOCO_CURTO'
  | 'ALMOCO_LONGO'
  | 'INTERJORNADA'
  | 'HORA_EXTRA_EXCESSIVA'
  | 'TRABALHO_FERIADO'
  | 'FACULTATIVO_SEM_PONTO'

const TZ = 'America/Recife'
const SEQUENCE: PunchType[] = ['ENTRADA', 'SAIDA_ALMOCO', 'RETORNO_ALMOCO', 'SAIDA']
const PUNCH_LABEL: Record<PunchType, string> = {
  ENTRADA: 'Entrada',
  SAIDA_ALMOCO: 'Saída p/ almoço',
  RETORNO_ALMOCO: 'Retorno do almoço',
  SAIDA: 'Saída',
}

const MIN_LUNCH_MIN = 60           // CLT art. 71: jornada > 6h exige intervalo mínimo de 1h
const MAX_LUNCH_MIN = 120          // CLT art. 71: intervalo máximo de 2h
const LUNCH_REQUIRED_AFTER_MIN = 6 * 60
const MIN_REST_BETWEEN_DAYS_MIN = 11 * 60  // CLT art. 66
const MAX_OVERTIME_MIN = 120       // CLT art. 59: no máximo 2h extras por dia
const POOR_GPS_ACCURACY_M = 200

export const MAX_PERIOD_DAYS = 93

export function instantDayKey(d: Date) {
  return d.toLocaleDateString('en-CA', { timeZone: TZ })
}

export function calendarDayKey(d: Date) {
  return d.toISOString().slice(0, 10)
}

export function dayKeyToDate(key: string) {
  return new Date(`${key}T00:00:00.000Z`)
}

function addDays(key: string, n: number) {
  const d = dayKeyToDate(key)
  d.setUTCDate(d.getUTCDate() + n)
  return calendarDayKey(d)
}

export function daysBetween(fromKey: string, toKey: string) {
  return Math.round((dayKeyToDate(toKey).getTime() - dayKeyToDate(fromKey).getTime()) / 86400000)
}

function weekday(key: string) {
  return new Date(`${key}T12:00:00Z`).getUTCDay() // 0 = domingo
}

function hhmm(d: Date) {
  return d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
}

function ddmm(key: string) {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`
}

function dur(min: number) {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}min`
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`
}

// Tudo que a análise e a folha precisam do período, numa leitura só
async function loadPeriod(userId: string, startKey: string, endKey: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { contractHours: true, workSchedule: true, hireDate: true, createdAt: true, unit: true },
  })
  if (!user) return null

  // um dia antes do período, só para medir o descanso entre jornadas do primeiro dia
  const fetchFrom = new Date(`${addDays(startKey, -1)}T00:00:00-03:00`)
  const fetchTo = new Date(`${endKey}T23:59:59.999-03:00`)
  const startDate = dayKeyToDate(startKey)
  const endDate = dayKeyToDate(endKey)

  const [entries, absences, dayOffs, vacations, adjustments, holidays] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { userId, timestamp: { gte: fetchFrom, lte: fetchTo } },
      select: { id: true, type: true, timestamp: true, latitude: true, longitude: true, accuracy: true, photoUrl: true },
      orderBy: { timestamp: 'asc' },
    }),
    prisma.absence.findMany({
      where: { userId, status: 'APPROVED', date: { lte: endDate }, OR: [{ endDate: { gte: startDate } }, { endDate: null, date: { gte: startDate } }] },
      select: { date: true, endDate: true, type: true, partial: true, startTime: true, endTime: true },
    }),
    prisma.dayOff.findMany({ where: { userId, status: 'APPROVED', date: { gte: startDate, lte: endDate } }, select: { date: true } }),
    prisma.vacation.findMany({
      where: { userId, status: 'APPROVED', startDate: { lte: endDate }, endDate: { gte: startDate } },
      select: { startDate: true, endDate: true },
    }),
    prisma.timeAdjustment.findMany({
      where: { userId, status: 'APPROVED', date: { gte: startDate, lte: endDate } },
      select: { id: true, date: true, punchType: true, requestedTime: true, reason: true },
    }),
    holidaysForUser(user.unit, startDate, endDate),
  ])

  const byDay = new Map<string, typeof entries>()
  for (const e of entries) {
    const k = instantDayKey(e.timestamp)
    if (!byDay.has(k)) byDay.set(k, [])
    byDay.get(k)!.push(e)
  }

  // motivo aprovado que dispensa o ponto no dia (férias, folga, ausência)
  const leave = new Map<string, string>()
  for (const v of vacations) {
    const last = calendarDayKey(v.endDate)
    for (let k = calendarDayKey(v.startDate); k <= last; k = addDays(k, 1)) leave.set(k, 'Férias')
  }
  for (const d of dayOffs) leave.set(calendarDayKey(d.date), 'Folga')
  // ausência parcial não dispensa o dia, só explica as batidas que faltam
  const partialLeave = new Map<string, string>()
  for (const a of absences) {
    const part = partialLabel(a)
    if (part) {
      partialLeave.set(calendarDayKey(a.date), `${ABSENCE_LABEL[a.type] ?? 'Ausência'} (${part})`)
      continue
    }
    const last = calendarDayKey(a.endDate ?? a.date)
    for (let k = calendarDayKey(a.date); k <= last; k = addDays(k, 1)) leave.set(k, ABSENCE_LABEL[a.type] ?? 'Ausência')
  }

  // pontos lançados/alterados por solicitação de ajuste aprovada
  const adjustedPunch = new Set(adjustments.map(a => `${calendarDayKey(a.date)}|${a.punchType}`))

  return {
    user,
    byDay,
    leave,
    partialLeave,
    adjustments,
    adjustedPunch,
    holidays,
    todayKey: instantDayKey(new Date()),
    hireKey: user.hireDate ? calendarDayKey(user.hireDate) : instantDayKey(user.createdAt),
    contractMin: Math.round(user.contractHours * 60),
    schedule: user.workSchedule,
  }
}

const ABSENCE_LABEL: Record<string, string> = { FALTA: 'Falta', ATESTADO: 'Atestado', ABONADA: 'Falta abonada' }

type DayEntry = { type: PunchType; timestamp: Date }

const minsBetween = (a?: Date, b?: Date) => (a && b ? Math.round((b.getTime() - a.getTime()) / 60000) : null)

// mesmo cálculo de recalcTotalMinutes (time-entries.service)
function dayTotals(dayEntries: DayEntry[]) {
  const at: Partial<Record<PunchType, Date>> = {}
  for (const e of dayEntries) if (!at[e.type]) at[e.type] = e.timestamp
  const lunch = minsBetween(at.SAIDA_ALMOCO, at.RETORNO_ALMOCO)
  let worked: number | null = null
  if (at.ENTRADA && at.SAIDA) worked = minsBetween(at.ENTRADA, at.SAIDA)! - (lunch ?? 0)
  else if (at.ENTRADA && at.SAIDA_ALMOCO) worked = minsBetween(at.ENTRADA, at.SAIDA_ALMOCO)
  return { at, lunch, worked: worked !== null ? Math.max(0, worked) : null }
}

// dia que a escala do colaborador cobra (sem contar feriados)
function isWeekdayKey(key: string, schedule: string) {
  return scheduleMinutes(weekday(key), schedule) > 0
}

export async function analyzePeriod(userId: string, startKey: string, endKey: string): Promise<AnalyzedFinding[]> {
  const p = await loadPeriod(userId, startKey, endKey)
  if (!p) return []
  const { byDay, leave, partialLeave, adjustments, adjustedPunch, holidays, todayKey, hireKey, contractMin, schedule } = p

  const findings: AnalyzedFinding[] = []
  const add = (dateKey: string, type: FindingType, severity: AuditSeverity, description: string, refId: string | null = null) =>
    findings.push({ dateKey, type, severity, description, refId })

  for (let key = startKey; key <= endKey; key = addDays(key, 1)) {
    if (key > todayKey || key < hireKey) continue
    const isToday = key === todayKey
    const dayEntries = byDay.get(key) ?? []
    const holiday = holidays.get(key)
    const isFeriado = holiday?.type === 'FERIADO'
    const isFacultativo = holiday?.type === 'FACULTATIVO'

    if (dayEntries.length === 0) {
      if ((isWeekdayKey(key, schedule) || holiday?.type === 'DIA_UTIL') && !isToday && !leave.has(key) && !isFeriado) {
        if (isFacultativo) {
          add(key, 'FACULTATIVO_SEM_PONTO', 'INFO', `Ponto facultativo (${holiday!.name}) sem batidas — confirmar se o dia foi liberado.`)
        } else {
          add(key, 'DIA_SEM_PONTO', 'CRITICAL', holiday?.type === 'DIA_UTIL'
            ? `Dia útil combinado (${holiday.name}) sem nenhuma batida e sem falta, atestado, folga ou férias aprovados.`
            : partialLeave.has(key)
              ? `Dia útil sem nenhuma batida, mas a ausência aprovada é só parcial: ${partialLeave.get(key)}.`
              : 'Dia útil sem nenhuma batida e sem falta, atestado, folga ou férias aprovados.')
        }
      }
      continue
    }

    if (isFeriado) {
      add(key, 'TRABALHO_FERIADO', 'INFO', `Batidas em feriado (${holiday!.name}) — conferir pagamento em dobro.`)
    }

    // ── sequência das batidas
    const types = dayEntries.map(e => e.type)
    const inOrder = types.length <= SEQUENCE.length && types.every((t, i) => t === SEQUENCE[i])
    if (!inOrder) {
      add(key, 'ORDEM_INVALIDA', 'WARNING',
        `Batidas fora da sequência esperada: ${dayEntries.map(e => `${PUNCH_LABEL[e.type]} ${hhmm(e.timestamp)}`).join(' → ')}.`)
    } else if (!isToday && types.length < SEQUENCE.length) {
      const missing = SEQUENCE.slice(types.length).map(t => PUNCH_LABEL[t]).join(', ')
      // meio expediente/dia liberado: em feriado e ponto facultativo a batida incompleta é só informativa
      const reduced = isFeriado || isFacultativo
      const part = partialLeave.get(key)
      add(key, 'BATIDAS_INCOMPLETAS', reduced || part ? 'INFO' : 'WARNING',
        `${types.length} de 4 batidas — faltando: ${missing}.${reduced ? ` Dia de ${isFeriado ? 'feriado' : 'ponto facultativo'} (${holiday!.name}).` : ''}${part ? ` ${part}.` : ''}`)
    }

    // ── jornada e intervalo
    const { at, lunch, worked } = dayTotals(dayEntries)

    if (lunch !== null && lunch >= 0) {
      if (lunch < MIN_LUNCH_MIN && worked !== null && worked > LUNCH_REQUIRED_AFTER_MIN) {
        add(key, 'ALMOCO_CURTO', 'WARNING',
          `Intervalo de almoço de ${dur(lunch)} (${hhmm(at.SAIDA_ALMOCO!)}–${hhmm(at.RETORNO_ALMOCO!)}) numa jornada de ${dur(worked)}. Mínimo de 1h para jornada acima de 6h (CLT art. 71).`)
      } else if (lunch > MAX_LUNCH_MIN) {
        add(key, 'ALMOCO_LONGO', 'INFO',
          `Intervalo de almoço de ${dur(lunch)} (${hhmm(at.SAIDA_ALMOCO!)}–${hhmm(at.RETORNO_ALMOCO!)}). Máximo de 2h (CLT art. 71).`)
      }
    }

    if (worked !== null && worked > contractMin + MAX_OVERTIME_MIN) {
      add(key, 'HORA_EXTRA_EXCESSIVA', 'WARNING',
        `Jornada de ${dur(worked)} — ${dur(worked - contractMin)} além das ${dur(contractMin)} contratadas. Limite de 2h extras por dia (CLT art. 59).`)
    }

    // ── descanso desde a saída do dia anterior
    const prevKey = addDays(key, -1)
    const prevSaida = (byDay.get(prevKey) ?? []).filter(e => e.type === 'SAIDA').pop()
    if (prevSaida && at.ENTRADA) {
      const rest = minsBetween(prevSaida.timestamp, at.ENTRADA)!
      if (rest >= 0 && rest < MIN_REST_BETWEEN_DAYS_MIN) {
        add(key, 'INTERJORNADA', 'WARNING',
          `Descanso de ${dur(rest)} entre a saída de ${ddmm(prevKey)} (${hhmm(prevSaida.timestamp)}) e a entrada (${hhmm(at.ENTRADA)}). Mínimo de 11h (CLT art. 66).`)
      }
    }

    // ── cada batida: selfie, GPS e precisão (ajustes aprovados já são explicados pelo próprio achado)
    for (const e of dayEntries) {
      if (adjustedPunch.has(`${key}|${e.type}`)) continue
      const label = `${PUNCH_LABEL[e.type]} às ${hhmm(e.timestamp)}`
      const hasGps = e.latitude != null && e.longitude != null
      const hasPhoto = !!e.photoUrl
      if (!hasGps && !hasPhoto) {
        add(key, 'PONTO_MANUAL', 'WARNING', `${label} sem GPS e sem selfie — provável lançamento manual sem ajuste aprovado.`, e.id)
      } else if (!hasPhoto) {
        add(key, 'SEM_SELFIE', 'WARNING', `${label} registrada sem selfie.`, e.id)
      } else if (!hasGps) {
        add(key, 'SEM_GPS', 'WARNING', `${label} registrada sem localização GPS.`, e.id)
      } else if (e.accuracy != null && e.accuracy > POOR_GPS_ACCURACY_M) {
        add(key, 'GPS_IMPRECISO', 'INFO', `${label} com GPS impreciso (margem de ${Math.round(e.accuracy)}m).`, e.id)
      }
    }
  }

  for (const a of adjustments) {
    const key = calendarDayKey(a.date)
    if (key > todayKey) continue
    add(key, 'AJUSTE_APROVADO', 'INFO',
      `${PUNCH_LABEL[a.punchType]} lançada/alterada para ${hhmm(a.requestedTime)} por ajuste aprovado. Motivo do funcionário: "${a.reason}".`, a.id)
  }

  const sevOrder: Record<AuditSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 }
  return findings.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || sevOrder[a.severity] - sevOrder[b.severity])
}

// ─────────────── Folha de ponto: uma linha por dia com as batidas em colunas ───────────────

export interface SheetPunch { time: string; adjusted: boolean }
export type SheetKind = 'normal' | 'feriado' | 'facultativo' | 'fim_de_semana' | 'afastamento' | 'sem_ponto' | 'hoje'
export interface SheetRow {
  date: string                                   // 'YYYY-MM-DD'
  weekday: number                                // 0 = domingo
  kind: SheetKind
  punches: Partial<Record<PunchType, SheetPunch>>
  extraPunches: (SheetPunch & { type: PunchType })[]   // batidas repetidas além das 4
  workedMinutes: number | null
  notes: string[]
}

export async function buildSheet(userId: string, startKey: string, endKey: string): Promise<SheetRow[]> {
  const p = await loadPeriod(userId, startKey, endKey)
  if (!p) return []
  const { byDay, leave, partialLeave, adjustedPunch, holidays, todayKey, hireKey, schedule } = p

  const rows: SheetRow[] = []
  const first = startKey > hireKey ? startKey : hireKey
  const last = endKey < todayKey ? endKey : todayKey
  for (let key = first; key <= last; key = addDays(key, 1)) {
    const dayEntries = byDay.get(key) ?? []
    const holiday = holidays.get(key)
    const leaveLabel = leave.get(key)
    const notes: string[] = []
    if (holiday) notes.push(`${HOLIDAY_LABEL[holiday.type]}: ${holiday.name}`)
    if (leaveLabel) notes.push(leaveLabel)
    if (partialLeave.has(key)) notes.push(partialLeave.get(key)!)

    const punches: SheetRow['punches'] = {}
    const extraPunches: SheetRow['extraPunches'] = []
    let anyAdjusted = false
    for (const e of dayEntries) {
      const sp = { time: hhmm(e.timestamp), adjusted: adjustedPunch.has(`${key}|${e.type}`) }
      if (sp.adjusted) anyAdjusted = true
      if (!punches[e.type]) punches[e.type] = sp
      else extraPunches.push({ ...sp, type: e.type })
    }
    const types = dayEntries.map(e => e.type)
    if (dayEntries.length > 0 && !(types.length <= SEQUENCE.length && types.every((t, i) => t === SEQUENCE[i]))) {
      notes.push('Batidas fora de ordem')
    }
    if (anyAdjusted) notes.push('Inclui ajuste aprovado')

    let kind: SheetKind = 'normal'
    if (key === todayKey) kind = 'hoje'
    else if (holiday?.type === 'FERIADO') kind = 'feriado'
    else if (leaveLabel) kind = 'afastamento'
    else if (holiday?.type === 'FACULTATIVO') kind = 'facultativo'
    else if (!isWeekdayKey(key, schedule) && holiday?.type !== 'DIA_UTIL') kind = 'fim_de_semana'
    else if (dayEntries.length === 0) kind = 'sem_ponto'

    if (dayEntries.length === 0) {
      if (kind === 'sem_ponto') notes.push('Sem ponto')
      if (kind === 'fim_de_semana') notes.push('Fim de semana')
    }
    if (key === todayKey) notes.push('Dia em andamento')

    rows.push({
      date: key,
      weekday: weekday(key),
      kind,
      punches,
      extraPunches,
      workedMinutes: dayEntries.length ? dayTotals(dayEntries).worked : null,
      notes,
    })
  }
  return rows
}

export function findingKey(f: { dateKey: string; type: string; refId: string | null }) {
  return `${f.dateKey}|${f.type}|${f.refId ?? ''}`
}
