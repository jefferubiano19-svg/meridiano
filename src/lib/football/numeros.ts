/* Funciones numéricas compartidas (una decisión en un lugar: antes estaban copiadas en mercados, publish, review y regla-k). */

/** Mediana; con un número par de valores, el punto medio de los dos centrales. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Log-odds con la probabilidad recortada a [0,01, 0,99]. */
export function logit(p: number): number {
  const x = Math.min(0.99, Math.max(0.01, p));
  return Math.log(x / (1 - x));
}
