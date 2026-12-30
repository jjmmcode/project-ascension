/**
 * Récords y tendencia por ejercicio. Los récords usan números reales (sin 1RM estimado: con 10–20
 * reps las fórmulas pierden precisión, LeSuer 1997; Reynolds 2006). La fuerza estimada (Epley) se usa
 * solo para comparar series con distinto peso y en el gráfico.
 * - Mejor serie: la de más carga; a igual carga, la de más reps (o más segundos).
 * - Récord: una serie que supera tu mejor serie de siempre.
 * - Tendencia: la última sesión de hace ≥ 4 semanas frente a la de hoy; y resúmenes por semana y mes.
 */
import { isoWeekStart, localDateKey } from '@/lib/time';
import { e1rm, isForced, type SetLike } from '@/features/training/overload';

export interface HistorySession {
  workoutId: string;
  startedAt: string;
  sets: SetLike[];
}

const load = (s: SetLike) => (s.loadMode === 'assisted' ? -(s.assistanceKg ?? 0) : (s.weightKg ?? 0));
const effort = (s: SetLike) => (s.exerciseType === 'time' ? (s.durationSeconds ?? 0) : (s.repetitions ?? 0));

/** > 0 si `a` es mejor que `b`. */
export function compareSets(a: SetLike, b: SetLike): number {
  const dl = load(a) - load(b);
  if (Math.abs(dl) > 0.05) return dl;
  return effort(a) - effort(b);
}

export function bestSet(sets: SetLike[]): SetLike | null {
  const done = sets.filter((s) => s.completed !== false && effort(s) > 0 && !isForced(s));
  return done.reduce<SetLike | null>((best, s) => (!best || compareSets(s, best) > 0 ? s : best), null);
}

/** ¿La serie supera la mejor de siempre? Sin historial no hay récord (la primera vez no cuenta). */
export function isRecord(previousBest: SetLike | null, set: SetLike): boolean {
  return !!previousBest && set.completed !== false && !isForced(set) && effort(set) > 0 && compareSets(set, previousBest) > 0;
}

/** Mayor fuerza estimada (Epley) entre las series con peso externo; null si no aplica. */
export function bestE1rm(sets: SetLike[]): number | null {
  let best: number | null = null;
  for (const s of sets) {
    if (s.completed === false || isForced(s) || s.loadMode !== 'external' || s.exerciseType !== 'reps') continue;
    if (!(s.weightKg && s.weightKg > 0 && s.repetitions && s.repetitions > 0)) continue;
    const v = e1rm(s.weightKg, s.repetitions);
    if (best == null || v > best) best = v;
  }
  return best;
}

export const volumeOf = (sets: SetLike[]) =>
  sets.filter((s) => s.completed !== false).reduce((a, s) => a + Math.max(0, s.weightKg ?? 0) * (s.repetitions ?? 0), 0);

const DAY = 86_400_000;

/** Última sesión hecha hace al menos `weeks` semanas antes de `now`. */
export function sessionWeeksAgo(history: HistorySession[], now: Date, weeks = 4): HistorySession | null {
  const limit = now.getTime() - weeks * 7 * DAY;
  return (
    [...history].filter((h) => Date.parse(h.startedAt) <= limit).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null
  );
}

export interface Trend {
  /** Diferencia de carga de la mejor serie (kg; en asistida, menos asistencia es positivo). */
  bestLoadDeltaKg: number;
  /** Diferencia de reps (o segundos) de la mejor serie, a igual carga. */
  bestEffortDelta: number;
  /** % de cambio de volumen (peso × reps) entre sesiones; null si no aplica. */
  volumePct: number | null;
  /** % de cambio de la fuerza estimada de la mejor serie; null si no aplica. */
  e1rmPct: number | null;
  daysAgo: number;
}

export function trendVs(past: HistorySession, current: SetLike[], now: Date): Trend | null {
  const a = bestSet(past.sets);
  const b = bestSet(current);
  if (!a || !b) return null;
  const vp = volumeOf(past.sets);
  const vc = volumeOf(current);
  const ea = bestE1rm(past.sets);
  const eb = bestE1rm(current);
  return {
    bestLoadDeltaKg: load(b) - load(a),
    bestEffortDelta: Math.abs(load(b) - load(a)) <= 0.05 ? effort(b) - effort(a) : 0,
    volumePct: vp > 0 && vc > 0 ? ((vc - vp) / vp) * 100 : null,
    e1rmPct: ea && eb ? ((eb - ea) / ea) * 100 : null,
    daysAgo: Math.round((now.getTime() - Date.parse(past.startedAt)) / DAY),
  };
}

export interface PeriodPoint {
  key: string; // lunes de la semana (YYYY-MM-DD) o mes (YYYY-MM)
  best: SetLike | null;
  /** Carga de la mejor serie (kg; asistida en negativo). */
  bestLoadKg: number;
  bestEffort: number;
  volumeKg: number;
  /** Mayor fuerza estimada del periodo (kg); null si no lleva peso externo. */
  e1rmKg: number | null;
  sessions: number;
}

/** Mejor serie y volumen por semana (ISO, lunes) o por mes calendario. */
export function byPeriod(history: HistorySession[], period: 'week' | 'month'): PeriodPoint[] {
  const map = new Map<string, HistorySession[]>();
  for (const h of history) {
    const d = new Date(h.startedAt);
    const key = period === 'week' ? isoWeekStart(d) : localDateKey(d).slice(0, 7);
    map.set(key, [...(map.get(key) ?? []), h]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => {
      const all = list.flatMap((h) => h.sets);
      const best = bestSet(all);
      return {
        key,
        best,
        bestLoadKg: best ? load(best) : 0,
        bestEffort: best ? effort(best) : 0,
        volumeKg: volumeOf(all),
        e1rmKg: bestE1rm(all),
        sessions: list.length,
      };
    });
}

/** Récords logrados en cada sesión, recorriendo el historial en orden (para el resumen del mes). */
export function recordsBySession(history: HistorySession[]): Map<string, number> {
  const out = new Map<string, number>();
  let best: SetLike | null = null;
  for (const h of [...history].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
    const top = bestSet(h.sets);
    if (top && isRecord(best, top)) out.set(h.workoutId, 1);
    if (top && (!best || compareSets(top, best) > 0)) best = top;
  }
  return out;
}

export const RECORD_XP = 15;
export const RECORD_XP_CAP = 45;
