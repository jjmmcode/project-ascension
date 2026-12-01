/**
 * Unidades de peso por ejercicio (lógica pura). Todo se guarda en kg (ranks, 1RM, progresión);
 * la unidad solo cambia lo que se muestra y se anota. 1 lb = 0,45359237 kg (definición exacta, 1959).
 */
export type WeightUnit = 'kg' | 'lb';
export const LB_IN_KG = 0.45359237;

const round = (x: number, step: number) => Math.round(x / step) * step;

/** kg guardados → número a mostrar en la unidad elegida (lb a 0,1; kg a 0,01). */
export function toUnit(kg: number | null, unit: WeightUnit): number | null {
  if (kg == null) return null;
  return unit === 'lb' ? round(kg / LB_IN_KG, 0.1) : round(kg, 0.01);
}

/** Número anotado en la unidad elegida → kg a guardar. */
export function fromUnit(value: number | null, unit: WeightUnit): number | null {
  if (value == null) return null;
  return unit === 'lb' ? Math.round(value * LB_IN_KG * 10000) / 10000 : value;
}

/** Valor sugerido en la unidad elegida: en lb se redondea al medio libra más cercano. */
export function suggestionInUnit(kg: number, unit: WeightUnit): number {
  return unit === 'lb' ? round(kg / LB_IN_KG, 0.5) : kg;
}
