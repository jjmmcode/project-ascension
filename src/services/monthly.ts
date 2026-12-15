import type { Db } from '@/database/types';
import { workoutsRepo } from '@/database/repositories/workouts';
import { recordsBySession, volumeOf } from '@/features/training/records';
import { localDateKey } from '@/lib/time';

export interface MonthStats {
  month: string; // YYYY-MM
  sessions: number;
  volumeKg: number;
  records: number;
}

/**
 * Resumen por mes calendario: sesiones, volumen (peso × reps) y récords personales
 * (sesiones en que la mejor serie de un ejercicio superó a la de siempre).
 */
export async function monthlyStats(db: Db, profileId: string): Promise<Map<string, MonthStats>> {
  const rows = await db.getAllAsync<{ id: string; started_at: string }>(
    `SELECT id, started_at FROM workouts WHERE profile_id = ? AND status = 'completed' AND deleted_at IS NULL`,
    [profileId],
  );
  const monthOf = new Map(rows.map((r) => [r.id, localDateKey(new Date(r.started_at)).slice(0, 7)]));
  const out = new Map<string, MonthStats>();
  const get = (m: string) => {
    const v = out.get(m) ?? { month: m, sessions: 0, volumeKg: 0, records: 0 };
    out.set(m, v);
    return v;
  };
  for (const m of monthOf.values()) get(m).sessions++;
  const exercises = await db.getAllAsync<{ exercise_id: string }>(
    `SELECT DISTINCT s.exercise_id FROM workout_sets s JOIN workouts w ON w.id = s.workout_id
     WHERE w.profile_id = ? AND w.status = 'completed' AND w.deleted_at IS NULL AND s.completed = 1`,
    [profileId],
  );
  for (const { exercise_id } of exercises) {
    const history = await workoutsRepo.exerciseHistory(db, profileId, exercise_id);
    for (const h of history) get(monthOf.get(h.workoutId) ?? localDateKey(new Date(h.startedAt)).slice(0, 7)).volumeKg += volumeOf(h.sets);
    for (const [workoutId] of recordsBySession(history)) {
      const m = monthOf.get(workoutId);
      if (m) get(m).records++;
    }
  }
  return out;
}

/** Clave YYYY-MM del mes de `d` desplazado `offset` meses. */
export function monthKey(d: Date, offset = 0): string {
  const x = new Date(d.getFullYear(), d.getMonth() + offset, 15);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}
