import { z } from 'zod';
import type { Db } from '@/database/types';
import { settingsRepo } from '@/database/repositories/settings';
import { transaction } from '@/database/transaction';
import { getLibraryExercise } from '@/features/exercises/library';
import { findOption } from '@/features/training/exerciseOptions';
import { DEFAULT_BAR_KG, isBarLoaded } from '@/features/training/barbell';

const KEY = 'bar.weights';
const schema = z.record(z.string(), z.number().min(0).max(40));

export const libraryIdOf = (exerciseId: string) => findOption(exerciseId)?.libraryId ?? exerciseId;
export const exerciseUsesBar = (exerciseId: string) => isBarLoaded(getLibraryExercise(libraryIdOf(exerciseId))?.equipment);

export async function getBarWeights(db: Db, profileId: string): Promise<Record<string, number>> {
  return (await settingsRepo.get(db, profileId, KEY, schema)) ?? {};
}

/**
 * Ejercicios donde por defecto se anotan los discos y se suma la barra olímpica: los press con barra
 * (el usuario carga la barra de 20 kg). En el resto de ejercicios con barra (curl, remo…) muchas barras
 * son fijas, con el peso ya incluido: por defecto se anota el total, y se puede activar la barra a mano.
 */
export const BAR_BY_DEFAULT = new Set(['ek-0042', 'ek-0043', 'ek-0051']);

/**
 * Peso de la barra a sumar, o null si se anota el total.
 * El ajuste del usuario manda (0 = anotar el total); si no hay, se usa el valor por defecto del ejercicio.
 */
export function barFor(weights: Record<string, number>, exerciseId: string): number | null {
  if (!exerciseUsesBar(exerciseId)) return null;
  const chosen = weights[exerciseId];
  if (chosen != null) return chosen > 0 ? chosen : null;
  return BAR_BY_DEFAULT.has(exerciseId) ? DEFAULT_BAR_KG : null;
}

/**
 * Cambia el peso de la barra de un ejercicio. Las series ya guardadas conservan su total;
 * solo cambia cuánto se muestra como discos.
 */
export async function setBarWeight(db: Db, profileId: string, exerciseId: string, kg: number): Promise<void> {
  const all = await getBarWeights(db, profileId);
  await settingsRepo.set(db, profileId, KEY, schema, { ...all, [exerciseId]: kg });
}

const MIGRATION_KEY = 'update.2026-11-30.barbellPlates';
const migrationSchema = z.object({ sets: z.number(), exercises: z.array(z.string()) });

/**
 * 30-11-2026: hasta hoy, en los ejercicios con barra el usuario anotaba solo los discos.
 * Se suma una vez la barra estándar (20 kg) a esas series para que el historial guarde el total.
 */
export async function migrateBarbellPlates(db: Db, profileId: string): Promise<{ sets: number; exercises: string[] } | null> {
  if (await settingsRepo.get(db, profileId, MIGRATION_KEY, migrationSchema)) return null;
  return transaction(db, async (db) => {
    const rows = await db.getAllAsync<{ id: string; exercise_id: string; weight_kg: number }>(
      `SELECT s.id, s.exercise_id, s.weight_kg FROM workout_sets s
       JOIN workouts w ON w.id = s.workout_id
       JOIN exercises e ON e.id = s.exercise_id
       WHERE w.profile_id = ? AND s.weight_kg IS NOT NULL AND e.load_mode = 'external'`,
      [profileId],
    );
    const touched = new Set<string>();
    let n = 0;
    for (const r of rows) {
      if (!exerciseUsesBar(r.exercise_id)) continue;
      await db.runAsync('UPDATE workout_sets SET weight_kg = ? WHERE id = ?', [Math.min(500, r.weight_kg + DEFAULT_BAR_KG), r.id]);
      touched.add(r.exercise_id);
      n++;
    }
    const result = { sets: n, exercises: [...touched] };
    await settingsRepo.set(db, profileId, MIGRATION_KEY, migrationSchema, result);
    return result;
  });
}

const REVERT_KEY = 'update.2026-12-01.barbellRevert';

/**
 * 01-12-2026: la barra se sumaba a todos los ejercicios con barra, pero las barras fijas del curl ya
 * traen su peso. En los ejercicios con barra que no son press (y sin ajuste del usuario) se resta
 * una vez lo que se había sumado: la migración del 30-11 y lo anotado desde entonces (+20 en cada serie).
 */
export async function revertBarbellOutsidePresses(db: Db, profileId: string): Promise<{ sets: number; exercises: string[] } | null> {
  if (await settingsRepo.get(db, profileId, REVERT_KEY, migrationSchema)) return null;
  const weights = await getBarWeights(db, profileId);
  return transaction(db, async (db) => {
    const rows = await db.getAllAsync<{ id: string; exercise_id: string; weight_kg: number }>(
      `SELECT s.id, s.exercise_id, s.weight_kg FROM workout_sets s
       JOIN workouts w ON w.id = s.workout_id
       JOIN exercises e ON e.id = s.exercise_id
       WHERE w.profile_id = ? AND s.weight_kg IS NOT NULL AND e.load_mode = 'external'`,
      [profileId],
    );
    const touched = new Set<string>();
    let n = 0;
    for (const r of rows) {
      if (!exerciseUsesBar(r.exercise_id) || BAR_BY_DEFAULT.has(r.exercise_id) || weights[r.exercise_id] != null) continue;
      await db.runAsync('UPDATE workout_sets SET weight_kg = ? WHERE id = ?', [Math.max(0, r.weight_kg - DEFAULT_BAR_KG), r.id]);
      touched.add(r.exercise_id);
      n++;
    }
    const result = { sets: n, exercises: [...touched] };
    await settingsRepo.set(db, profileId, REVERT_KEY, migrationSchema, result);
    return result;
  });
}

/** Todos los curl con barra de la biblioteca (01-12-2026: el usuario los usa con barras fijas). */
export const BARBELL_CURLS = [
  'ek-0211', 'ek-0239', 'ek-0226', 'ek-0218', 'ek-0250', 'ek-0219', 'ek-0245',
  'ek-0222', 'ek-0242', 'ek-0215', 'ek-0234', 'ek-0254',
];
const CURLS_KEY = 'update.2026-12-01b.curlsTotal';

/**
 * 01-12-2026 (b): los curl se anotan como peso total. Se quita cualquier barra elegida a mano en
 * esos ejercicios y, en los que la corrección anterior saltó por tener ese ajuste, se restan los
 * 20 kg sumados por error.
 */
export async function curlsAsTotal(db: Db, profileId: string): Promise<{ sets: number; exercises: string[] } | null> {
  if (await settingsRepo.get(db, profileId, CURLS_KEY, migrationSchema)) return null;
  const reverted = (await settingsRepo.get(db, profileId, REVERT_KEY, migrationSchema))?.exercises ?? [];
  const weights = await getBarWeights(db, profileId);
  return transaction(db, async (db) => {
    const skipped = BARBELL_CURLS.filter((id) => weights[id] != null && !reverted.includes(id));
    let n = 0;
    for (const id of skipped) {
      const rows = await db.getAllAsync<{ id: string; weight_kg: number }>(
        `SELECT s.id, s.weight_kg FROM workout_sets s JOIN workouts w ON w.id = s.workout_id
         WHERE w.profile_id = ? AND s.exercise_id = ? AND s.weight_kg IS NOT NULL`,
        [profileId, id],
      );
      for (const r of rows) {
        await db.runAsync('UPDATE workout_sets SET weight_kg = ? WHERE id = ?', [Math.max(0, r.weight_kg - DEFAULT_BAR_KG), r.id]);
        n++;
      }
    }
    const cleaned = Object.fromEntries(Object.entries(weights).filter(([id]) => !BARBELL_CURLS.includes(id)));
    await settingsRepo.set(db, profileId, KEY, schema, cleaned);
    const result = { sets: n, exercises: skipped };
    await settingsRepo.set(db, profileId, CURLS_KEY, migrationSchema, result);
    return result;
  });
}
