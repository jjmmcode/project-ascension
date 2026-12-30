/**
 * Sobrecarga progresiva: compara lo que hiciste con la última vez que hiciste el ejercicio.
 * Subir el peso o subir las repeticiones cuentan igual: dan hipertrofia similar
 * (Plotkin et al., PeerJ 2022; Chaves et al., 2024). Más peso con menos reps también es progreso:
 * así empieza la doble progresión. Bajar no se marca en rojo: los días malos existen.
 */
import type { LoadMode } from '@/features/training/load';

export interface SetLike {
  setNumber: number;
  repetitions: number | null;
  weightKg: number | null;
  assistanceKg: number | null;
  durationSeconds: number | null;
  loadMode: LoadMode;
  exerciseType: 'reps' | 'time';
  completed?: boolean;
  /** 'forced' = técnica perdida: no cuenta para progresar, fuerza estimada ni récords. */
  technique?: 'clean' | 'limit' | 'forced' | null;
}

export const isForced = (s: SetLike) => s.technique === 'forced';

export type OverloadKind = 'up' | 'same' | 'down';

export interface SetComparison {
  kind: OverloadKind;
  /** Cambio de fuerza estimada (Epley) en %, solo si bajó el peso de una serie con peso externo. */
  e1rmPct: number | null;
  /** Cambio de carga en kg (positivo = más exigente; en asistida, menos asistencia). */
  loadDeltaKg: number;
  repsDelta: number;
  secondsDelta: number;
}

const EPS = 0.05;
/** Margen de la fuerza estimada: ±2 % se considera igual (las fórmulas tienen error de unos kg). */
export const E1RM_TOLERANCE = 0.02;

/**
 * Fuerza estimada (1RM) con la fórmula de Epley: peso × (1 + reps/30). Solo para comparar series
 * con distinto peso; es más precisa con menos de 10 reps (Mayhew et al., 2008; DiStasio, 2014).
 */
export const e1rm = (kg: number, reps: number) => kg * (1 + reps / 30);
const e1rmOf = (s: SetLike) =>
  s.loadMode === 'external' && s.exerciseType === 'reps' && (s.weightKg ?? 0) > 0 && (s.repetitions ?? 0) > 0
    ? e1rm(s.weightKg!, s.repetitions!)
    : null;

/** Carga "efectiva" comparable: en asistida, menos asistencia es más carga. */
const load = (s: SetLike) => (s.loadMode === 'assisted' ? -(s.assistanceKg ?? 0) : (s.weightKg ?? 0));

export function compareSet(prev: SetLike | undefined, cur: SetLike): SetComparison | null {
  if (!prev) return null;
  const loadDeltaKg = load(cur) - load(prev);
  const repsDelta = (cur.repetitions ?? 0) - (prev.repetitions ?? 0);
  const secondsDelta = (cur.durationSeconds ?? 0) - (prev.durationSeconds ?? 0);
  let kind: OverloadKind;
  let e1rmPct: number | null = null;
  if (loadDeltaKg > EPS) kind = 'up';
  else if (loadDeltaKg < -EPS) {
    // Menos peso: cuenta como progreso si la fuerza estimada sube (p. ej. muchas más reps)
    const a = e1rmOf(prev);
    const b = e1rmOf(cur);
    if (a && b) {
      const r = b / a - 1;
      e1rmPct = Math.round(r * 1000) / 10;
      kind = r > E1RM_TOLERANCE ? 'up' : r >= -E1RM_TOLERANCE ? 'same' : 'down';
    } else kind = 'down';
  }
  else if (cur.exerciseType === 'time') kind = secondsDelta > 0 ? 'up' : secondsDelta < 0 ? 'down' : 'same';
  else kind = repsDelta > 0 ? 'up' : repsDelta < 0 ? 'down' : 'same';
  return { kind, e1rmPct, loadDeltaKg, repsDelta, secondsDelta };
}

/** Serie de la última vez con el mismo número; si había menos series, la última de esa vez. */
export function previousFor(last: SetLike[], setNumber: number): SetLike | undefined {
  return last.find((s) => s.setNumber === setNumber) ?? (last.length ? last[last.length - 1] : undefined);
}

export interface ExerciseOverload {
  improved: boolean;
  setsUp: number;
  setsDown: number;
  repsDelta: number;
  secondsDelta: number;
  /** Cambio de volumen (peso × reps) en %, solo si ambos tienen peso; null si no aplica. */
  volumePct: number | null;
  /** Reps (o segundos) de más frente a las mismas series de la última vez, sin bajar la carga. */
  matchedDelta: number;
}

const volume = (sets: SetLike[]) => sets.reduce((a, s) => a + (s.weightKg ?? 0) * (s.repetitions ?? 0), 0);

/**
 * Resumen del ejercicio frente a la última vez (solo series hechas). Mejora si:
 * - alguna serie subió y no bajaron más de las que subieron, o
 * - con la misma carga (ninguna serie más liviana) sumas más reps/segundos en las mismas series,
 *   aunque alguna serie suelta baje (p. ej. 12-9-8-7 → 11-11-10-10).
 */
export function compareExercise(last: SetLike[], current: SetLike[]): ExerciseOverload | null {
  const done = current.filter((s) => s.completed !== false);
  if (!last.length || !done.length) return null;
  let setsUp = 0;
  let setsDown = 0;
  let matchedDelta = 0;
  let noLighter = true;
  for (const s of done) {
    // Una serie forzada no cuenta como progreso (ni como bajada)
    if (isForced(s)) continue;
    const c = compareSet(previousFor(last, s.setNumber), s);
    if (c?.kind === 'up') setsUp++;
    if (c?.kind === 'down') setsDown++;
    if (c) {
      if (c.loadDeltaKg < -EPS) noLighter = false;
      matchedDelta += s.exerciseType === 'time' ? c.secondsDelta : c.repsDelta;
    }
  }
  const sum = (xs: SetLike[], f: (s: SetLike) => number) => xs.reduce((a, s) => a + f(s), 0);
  const vPrev = volume(last);
  const vCur = volume(done);
  const hasWeight = done[0]!.loadMode === 'external' && vPrev > 0 && vCur > 0;
  return {
    improved: (setsUp > 0 && setsUp >= setsDown) || (noLighter && matchedDelta > 0),
    setsUp,
    setsDown,
    repsDelta: sum(done, (s) => s.repetitions ?? 0) - sum(last, (s) => s.repetitions ?? 0),
    secondsDelta: sum(done, (s) => s.durationSeconds ?? 0) - sum(last, (s) => s.durationSeconds ?? 0),
    volumePct: hasWeight ? ((vCur - vPrev) / vPrev) * 100 : null,
    matchedDelta: noLighter ? matchedDelta : 0,
  };
}

/** XP por ejercicio con sobrecarga y tope por sesión (para no premiar forzar peso). */
export const OVERLOAD_XP = 10;
export const OVERLOAD_XP_CAP = 50;
