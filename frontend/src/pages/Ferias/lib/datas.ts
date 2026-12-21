const DIA = 86_400_000
export const toDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
export const toIso = (d: Date) => d.toISOString().slice(0, 10)
export const addDias = (iso: string, n: number) => toIso(new Date(toDate(iso).getTime() + n * DIA))
export const diffDias = (a: string, b: string) => Math.round((toDate(a).getTime() - toDate(b).getTime()) / DIA)
export const br = (iso?: string | null) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
export const brCurto = (iso?: string | null) => { if (!iso) return '—'; const [, m, d] = iso.split('-'); return `${d}/${m}` }
export const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
export const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
export const diaSemana = (iso: string) => DIAS_SEMANA[toDate(iso).getUTCDay()]
export const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
