interface PartialAbsence { partial?: string | null; startTime?: string | null; endTime?: string | null }

/** Complemento da ausência parcial para exibição; vazio quando é o dia inteiro. */
export function partialSuffix(a: PartialAbsence) {
  if (a.partial === 'MANHA') return ' · meio expediente (manhã)'
  if (a.partial === 'TARDE') return ' · meio expediente (tarde)'
  if (a.partial === 'HORARIO') return ` · das ${a.startTime} às ${a.endTime}`
  return ''
}
