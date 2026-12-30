/**
 * Sugerencia de progresión (doble progresión).
 * - Se trabaja dentro de un rango de repeticiones («10–12»; un número fijo «12» es su propio tope).
 * - Si en la última sesión TODAS las series llegaron al tope con el mismo peso → subir carga
 *   (ACSM: +2–10 % cuando superas el objetivo); se redondea al salto mínimo del equipamiento.
 * - Si no, mismo peso y buscar el tope en todas las series (subir repeticiones también progresa:
 *   Plotkin et al. 2022).
 * Asistidas: progresar = quitar asistencia. Peso corporal: añadir lastre.
 */
import type { LoadMode } from './load';

export interface LastSet {
  repetitions: number | null;
  weightKg: number | null;
  assistanceKg: number | null;
  /** 'forced' = técnica perdida (no cuenta para subir de peso). */
  technique?: 'clean' | 'limit' | 'forced' | null;
}

export type Suggestion =
  | { kind: 'increase'; fromKg: number; toKg: number; reps: number; field: 'weight' | 'assistance' }
  | { kind: 'reps'; kg: number | null; goalReps: number; field: 'weight' | 'assistance' }
  /** La mitad o más de las series salieron forzadas: bajar ~10 % y dominar la técnica. */
  | { kind: 'decrease'; fromKg: number; toKg: number; goalReps: number; forced: number; field: 'weight' | 'assistance' };

/** Bajada sugerida cuando la técnica se pierde (10 %: suficiente para recuperar el control). */
export const TECHNIQUE_DROP = 0.1;

/** "10–12" → [10, 12]; "12 por pierna" → [12, 12]; "30–45 s" → null (tiempo). */
export function repRange(target: string): [number, number] | null {
  if (/\bs\b|seg/i.test(target)) return null;
  const nums = target.match(/\d+/g)?.map(Number) ?? [];
  if (nums.length === 0) return null;
  const lo = nums[0]!;
  const hi = nums.length > 1 && nums[1]! >= lo ? nums[1]! : lo;
  return [lo, hi];
}

/** Salto mínimo razonable según el equipamiento. */
export function loadStep(equipment: readonly string[], plateBothSides: boolean): number {
  if (plateBothSides) return 5; // 2,5 kg por lado
  if (equipment.includes('dumbbell')) return 2;
  return 2.5;
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

export function suggestProgression(input: {
  target: string;
  loadMode: LoadMode;
  lastSets: LastSet[];
  step: number;
}): Suggestion | null {
  const range = repRange(input.target);
  if (!range || input.lastSets.length === 0) return null;
  const [lo, hi] = range;
  const assisted = input.loadMode === 'assisted';
  const field = assisted ? 'assistance' : 'weight';
  const loads = input.lastSets.map((s) => (assisted ? s.assistanceKg : s.weightKg) ?? 0);
  const same = loads.every((l) => Math.abs(l - loads[0]!) < 0.01);
  const forced = input.lastSets.filter((s) => s.technique === 'forced').length;
  // Una serie forzada no cuenta como «tope alcanzado»
  const allTop = input.lastSets.every((s) => (s.repetitions ?? 0) >= hi && s.technique !== 'forced');
  const kg = loads[0]!;

  if (forced * 2 >= input.lastSets.length) {
    const top = Math.max(...loads);
    if (assisted) {
      return { kind: 'decrease', fromKg: top, toKg: Math.round((top + Math.max(input.step, roundTo(Math.max(top, 10) * TECHNIQUE_DROP, input.step))) * 100) / 100, goalReps: hi, forced, field };
    }
    if (top > 0) {
      const drop = Math.max(input.step, roundTo(top * TECHNIQUE_DROP, input.step));
      return { kind: 'decrease', fromKg: top, toKg: Math.max(0, Math.round((top - drop) * 100) / 100), goalReps: hi, forced, field };
    }
  }

  if (same && allTop) {
    if (assisted) {
      if (kg <= 0) return null; // ya sin asistencia: pasar a dominadas normales
      const to = Math.max(0, kg - Math.max(input.step * 2, roundTo(kg * 0.1, input.step)));
      return { kind: 'increase', fromKg: kg, toKg: to, reps: lo, field };
    }
    const inc = Math.max(input.step, roundTo(kg * 0.05, input.step));
    return { kind: 'increase', fromKg: kg, toKg: Math.round((kg + inc) * 100) / 100, reps: lo, field };
  }
  return { kind: 'reps', kg: same ? kg : Math.max(...loads), goalReps: hi, field };
}

/**
 * Peso de trabajo actual: el mayor peso con el que, en tus últimas sesiones (hasta 3), hiciste una
 * serie sin perder la técnica (limpia, al límite o sin calificar) llegando al menos a objetivo − 2 reps.
 */
export function workingWeight(sessions: LastSet[][], goal: number | null): number | null {
  if (!goal) return null;
  let best: number | null = null;
  for (const sets of sessions.slice(-3)) {
    for (const s of sets) {
      if (s.technique === 'forced' || (s.repetitions ?? 0) < goal - 2 || !(s.weightKg && s.weightKg > 0)) continue;
      if (best == null || s.weightKg > best) best = s.weightKg;
    }
  }
  return best;
}
