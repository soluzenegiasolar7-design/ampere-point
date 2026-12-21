// Rodar com: npm run test:regras
import assert from 'node:assert/strict'
import { calcular, Calendario, direitoPorFaltas, addMeses, proximoAquisitivo, PeriodoIn, ParcelaIn } from './ferias.rules'

const cal = new Calendario([{ data: '2026-11-21', nome: 'N. Sra. da Apresentação', recorrente: true, unidade: 'Natal' }], 'Natal')
const parc = (inicio: string, dias: number, extra: Partial<ParcelaIn> = {}): ParcelaIn =>
  ({ inicio, dias, aprovada: true, contabAvisadaEm: null, colabAvisadoEm: null, pagoEm: null, ...extra })
const per = (x: Partial<PeriodoIn>): PeriodoIn =>
  ({ aqInicio: '2025-07-02', aqFim: '2026-07-01', faltas: 0, jaTirados: 0, abono: 0, abonoPedidoEm: null, parcelas: [], ...x })
const HOJE = '2026-12-18'
let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok -', nome) }

t('faltas reduzem o direito (art. 130)', () => {
  assert.deepEqual([0, 5, 6, 14, 15, 23, 24, 32, 33].map(direitoPorFaltas), [30, 30, 24, 24, 18, 18, 12, 12, 0])
  const r = calcular(per({ faltas: 8 }), cal, HOJE)
  assert.equal(r.direito, 24)
  assert.ok(r.avisos.some(a => a.includes('8 faltas')))
})

t('EDATE e próximo aquisitivo', () => {
  assert.equal(addMeses('2026-01-31', 1), '2026-02-28')
  assert.deepEqual(proximoAquisitivo('2025-03-11'), { aqInicio: '2025-03-11', aqFim: '2026-03-10' })
})

t('início na sexta (2 dias antes do domingo) é bloqueado', () => {
  const r = calcular(per({ aqInicio: '2026-07-30', aqFim: '2027-07-29', parcelas: [parc('2027-10-01', 30)] }), cal, HOJE)
  assert.ok(r.erros.some(e => e.includes('descanso semanal')), r.erros.join())
})

t('início na véspera de feriado é bloqueado; segunda é livre', () => {
  // 2027-11-15 é segunda (Proclamação) → início no sábado 13 ou domingo 14 bloqueia
  assert.ok(cal.bloqueioInicio('2027-11-13'))
  assert.ok(cal.bloqueioInicio('2027-11-14'))
  // 2027-11-21 é domingo; feriado local
  assert.equal(cal.bloqueioInicio('2027-01-04'), null) // segunda comum
  // Sexta-feira Santa 2027 = 26/03 → quarta 24/03 bloqueada
  assert.match(cal.bloqueioInicio('2027-03-24') || '', /Sexta-feira Santa/)
})

t('urgente / atenção / vencida pelo limite', () => {
  const base = { aqInicio: '2025-03-11', aqFim: '2026-03-10' }
  assert.equal(calcular(per(base), cal, HOJE).situacao, 'URGENTE') // tirar até 09/02/2027
  assert.equal(calcular(per(base), cal, '2027-02-10').situacao, 'VENCIDA')
  assert.equal(calcular(per({ aqInicio: '2025-05-27', aqFim: '2026-05-26' }), cal, HOJE).situacao, 'ATENCAO')
  assert.equal(calcular(per({ aqInicio: '2026-03-06', aqFim: '2027-03-05' }), cal, HOJE).situacao, 'EM_AQUISICAO')
})

t('terminar depois do limite = fora do prazo (dobro)', () => {
  const r = calcular(per({ parcelas: [parc('2027-06-21', 30)] }), cal, HOJE)
  assert.equal(r.limite, '2027-07-01')
  assert.equal(r.situacao, 'FORA_DO_PRAZO')
})

t('divisão: máximo 3, uma ≥14, demais ≥5', () => {
  const ok = calcular(per({ parcelas: [parc('2027-01-04', 14), parc('2027-02-01', 10), parc('2027-03-01', 6)] }), cal, HOJE)
  assert.deepEqual(ok.erros.filter(e => /parte|Parte|partes/.test(e) && !/atrasad/.test(e)), [])
  const ruim = calcular(per({ parcelas: [parc('2027-01-04', 10), parc('2027-02-01', 10), parc('2027-03-01', 4)] }), cal, HOJE)
  assert.ok(ruim.erros.some(e => e.includes('14 dias')))
  assert.ok(ruim.erros.some(e => e.includes('mínimo 5')))
  const quatro = calcular(per({ jaTirados: 5, parcelas: [parc('2027-01-04', 14), parc('2027-02-01', 6), parc('2027-03-01', 5)] }), cal, HOJE)
  assert.ok(quatro.erros.some(e => e.includes('4 partes')))
})

t('abono: até 1/3 e pedido 15 dias antes do fim do aquisitivo', () => {
  const r = calcular(per({ abono: 11 }), cal, HOJE)
  assert.ok(r.erros.some(e => e.includes('1/3')))
  assert.equal(r.prazoPedidoAbono, '2026-06-16')
  const tarde = calcular(per({ abono: 10, abonoPedidoEm: '2026-06-20' }), cal, HOJE)
  assert.ok(tarde.erros.some(e => e.includes('depois do prazo')))
})

t('prazos de contabilidade (45), aviso (30) e pagamento (2)', () => {
  const r = calcular(per({ parcelas: [parc('2027-01-14', 30)] }), cal, HOJE)
  const p = r.parcelas[0]
  assert.deepEqual([p.prazoContabilidade, p.prazoAvisoColaborador, p.prazoPagamento], ['2026-11-30', '2026-12-15', '2027-01-12'])
  assert.ok(r.avisos.some(a => a.includes('contabilidade')))
  assert.ok(r.erros.some(e => e.includes('aviso por escrito')))
  const feito = calcular(per({ parcelas: [parc('2027-01-14', 30, { contabAvisadaEm: '2026-11-20', colabAvisadoEm: '2026-12-10' })] }), cal, HOJE)
  assert.equal(feito.erros.length, 0, feito.erros.join())
  assert.equal(feito.situacao, 'PROGRAMADA')
})

console.log(`\n${n} testes passaram`)
