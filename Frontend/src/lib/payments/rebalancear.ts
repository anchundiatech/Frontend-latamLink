/**
 * Cambia el porcentaje de un destino y ajusta los demás en proporción, para que
 * el total sea siempre 100: el comerciante nunca hace la cuenta a mano.
 */
export function rebalancear<T extends { id: string; percentage: number }>(
  destinos: T[],
  id: string,
  valor: number
): T[] {
  const otros = destinos.filter((d) => d.id !== id)
  // Sin otros con quien compensar, no hay nada que repartir.
  if (otros.length === 0) return destinos.map((d) => ({ ...d, percentage: 100 }))
  const restante = 100 - valor
  const totalOtros = otros.reduce((suma, d) => suma + d.percentage, 0)

  let asignado = 0
  const nuevos = new Map<string, number>([[id, valor]])
  otros.forEach((d, i) => {
    // Se redondea hacia abajo y el último absorbe la diferencia exacta.
    const parte =
      i === otros.length - 1
        ? restante - asignado
        : totalOtros > 0
          ? Math.floor((d.percentage / totalOtros) * restante)
          : Math.floor(restante / otros.length)
    asignado += parte
    nuevos.set(d.id, Math.max(0, parte))
  })
  return destinos.map((d) => ({ ...d, percentage: nuevos.get(d.id)! }))
}
