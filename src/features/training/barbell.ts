/**
 * Ejercicios con barra cargada (lógica pura). Se anotan solo los discos y la app suma la barra:
 * total = discos + barra. Se guarda el total, que es lo que usan el 1RM, los ranks y la progresión.
 * La barra olímpica estándar pesa 20 kg; la de mujer, 15; las barras cortas o fijas, menos.
 */
export const DEFAULT_BAR_KG = 20;
export const BAR_OPTIONS = [20, 15, 10, 0] as const;

export const isBarLoaded = (equipment: readonly string[] | undefined): boolean => !!equipment?.includes('barbell');

/** Total guardado → discos a mostrar. */
export function platesFromTotal(totalKg: number | null, barKg: number): number | null {
  if (totalKg == null) return null;
  return Math.max(0, Math.round((totalKg - barKg) * 100) / 100);
}

/** Discos anotados → total a guardar. */
export function totalFromPlates(platesKg: number | null, barKg: number): number | null {
  if (platesKg == null) return null;
  return Math.round((platesKg + barKg) * 100) / 100;
}
