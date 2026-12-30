/**
 * Cumplimiento del objetivo de repeticiones (lógica pura).
 * - Serie «cumplida» si llega a las reps objetivo; «casi» si se queda a 1–2 reps: terminar a 1–2
 *   reps del fallo produce hipertrofia similar a llegar al fallo (Refalo et al., 2024).
 * - Es normal que las reps bajen de serie en serie (Willardson & Burkett; Senna et al., 2011): por eso
 *   el progreso se mide con el % del objetivo de toda la sesión frente a la última vez.
 * No da XP propio: si el % sube con el mismo peso, ya cuenta como sobrecarga progresiva.
 */
import type { Suggestion } from './progression';
import { repRange } from './progression';

export const NEAR_REPS = 2;
/**
 * Comparación justa durante la sesión: con la sesión a medias se comparan solo las series hechas
 * contra las mismas de la última vez; al terminar, el objetivo completo.
 */
export function adherenceVsLast(current: RepSet[], last: RepSet[], goal: number | null, plannedSets: number) {
  const done = current.filter((s) => s.completed !== false && s.exerciseType === 'reps');
  const finished = done.length >= current.length;
  const n = finished ? Math.max(plannedSets, done.length) : done.length;
  const today = adherence(done, goal, n);
  const before = last.length ? adherence(last, goal, n) : null;
  return { today, before, finished, diff: today && before ? today.pct - before.pct : null };
}

/** Caída de reps entre la primera y la última serie a partir de la cual se sugiere más descanso. */
export const REST_HINT_DROP = 4;

export type SetGoalStatus = 'done' | 'near' | null;

interface RepSet {
  repetitions: number | null;
  exerciseType: 'reps' | 'time';
  completed?: boolean;
  technique?: 'clean' | 'limit' | 'forced' | null;
}

/** Reps objetivo por serie: lo que pide la sugerencia de hoy o, si no hay, el tope del rango de la rutina. */
export function goalReps(suggestion: Suggestion | null | undefined, target: string | null | undefined): number | null {
  if (suggestion) return suggestion.kind === 'increase' ? suggestion.reps : suggestion.goalReps;
  const range = target ? repRange(target) : null;
  return range ? range[1] : null;
}

export function setStatus(reps: number | null, goal: number | null): SetGoalStatus {
  if (!goal || !reps || reps <= 0) return null;
  if (reps >= goal) return 'done';
  if (reps >= goal - NEAR_REPS) return 'near';
  return null;
}

export interface Adherence {
  reps: number;
  goalTotal: number;
  pct: number;
}

/**
 * % del objetivo (series × reps). Las reps de más cuentan: hacer más de lo pedido es progreso,
 * así que el % puede pasar de 100.
 */
export function adherence(sets: RepSet[], goal: number | null, plannedSets: number): Adherence | null {
  const done = sets.filter((s) => s.completed !== false && s.exerciseType === 'reps');
  if (!goal || !done.length) return null;
  const n = Math.max(plannedSets, 1);
  // Las reps de una serie forzada no cuentan para el objetivo
  const reps = done.slice(0, n).reduce((a, s) => a + (s.technique === 'forced' ? 0 : (s.repetitions ?? 0)), 0);
  const goalTotal = n * goal;
  return { reps, goalTotal, pct: Math.round((reps / goalTotal) * 100) };
}

/** Caída de reps de la primera a la última serie hecha (para sugerir más descanso). */
export function repDrop(sets: RepSet[]): { first: number; last: number } | null {
  const done = sets.filter((s) => s.completed !== false && s.exerciseType === 'reps' && (s.repetitions ?? 0) > 0);
  if (done.length < 3) return null;
  const first = done[0]!.repetitions!;
  const last = done[done.length - 1]!.repetitions!;
  return first - last >= REST_HINT_DROP ? { first, last } : null;
}
