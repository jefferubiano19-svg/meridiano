/* Formatos de número que comparten las páginas (coma decimal, como se lee en Colombia). */

/** Porcentaje con un decimal: 0,5 → «50,0 %». */
export const pct = (value: number) => `${(value * 100).toFixed(1).replace(".", ",")} %`;

/** Cuota con dos decimales: 1,9 → «1,90». */
export const num = (value: number) => value.toFixed(2).replace(".", ",");
