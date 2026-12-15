/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { templatesRepo } from '@/database/repositories/templates';
import { workoutsRepo } from '@/database/repositories/workouts';
import { ensureDefaultPlan, sessionTargets, startPrepared, type PreparedItem } from '@/services/plan';
import { finishWorkout } from '@/services/workoutSession';
import { monthlyStats } from '@/services/monthly';

let db: ReturnType<typeof createTestDb>;
let profileId: string;
beforeEach(async () => {
  db = createTestDb();
  await migrate(db);
  profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
  await ensureDefaultPlan(db, profileId);
});
afterEach(() => db.close());

async function chest() {
  const t = (await templatesRepo.list(db, profileId)).find((x) => x.name === 'Pecho y tríceps')!;
  const rows = await templatesRepo.exercises(db, t.id);
  const items: PreparedItem[] = rows.map((r) => ({
    rowId: r.id,
    exerciseId: r.exerciseId,
    exerciseName: r.exerciseName,
    exerciseType: r.exerciseType,
    sets: r.sets,
    target: r.target,
    notes: r.notes,
    skip: false,
  }));
  return { t, rows, items };
}

describe('preparar sesión', () => {
  it('solo hoy: salta, recorta series y agrega; la rutina no cambia y los objetivos de hoy mandan', async () => {
    const { t, rows, items } = await chest();
    items[0]!.skip = true;
    items[1]!.sets = 2;
    items[1]!.target = '8';
    items.push({ rowId: null, exerciseId: 'ek-9325', exerciseName: 'Elevaciones', exerciseType: 'reps', sets: 3, target: '15', notes: null, skip: false });
    const w = await startPrepared(db, profileId, t.id, items, false);
    const sets = await workoutsRepo.listSets(db, w.id);
    expect(sets.some((s) => s.exerciseId === rows[0]!.exerciseId)).toBe(false);
    expect(sets.filter((s) => s.exerciseId === rows[1]!.exerciseId)).toHaveLength(2);
    expect(sets.filter((s) => s.exerciseId === 'ek-9325')).toHaveLength(3);
    const targets = await sessionTargets(db, w);
    expect(targets.get(rows[1]!.exerciseId)!.target).toBe('8');
    expect(targets.get('ek-9325')!.sets).toBe(3);
    expect(targets.has(rows[0]!.exerciseId)).toBe(false);
    const after = await templatesRepo.exercises(db, t.id);
    expect(after.map((r) => [r.exerciseId, r.sets, r.target])).toEqual(rows.map((r) => [r.exerciseId, r.sets, r.target]));
  });

  it('guardar en la rutina: aplica cambios, quita el saltado y respeta el orden', async () => {
    const { t, rows, items } = await chest();
    items[0]!.skip = true;
    items[1]!.sets = 5;
    const added: PreparedItem = { rowId: null, exerciseId: 'ek-9325', exerciseName: 'Elevaciones', exerciseType: 'reps', sets: 3, target: '15', notes: null, skip: false };
    const reordered = [added, ...items];
    const w = await startPrepared(db, profileId, t.id, reordered, true);
    const after = await templatesRepo.exercises(db, t.id);
    expect(after[0]!.exerciseId).toBe('ek-9325');
    expect(after.some((r) => r.id === rows[0]!.id)).toBe(false);
    expect(after.find((r) => r.id === rows[1]!.id)!.sets).toBe(5);
    expect((await workoutsRepo.listSets(db, w.id)).filter((s) => s.exerciseId === 'ek-9325')).toHaveLength(3);
  });

  it('no deja empezar sin ejercicios', async () => {
    const { t, items } = await chest();
    await expect(startPrepared(db, profileId, t.id, items.map((i) => ({ ...i, skip: true })), false)).rejects.toThrow(/al menos/);
  });
});

describe('récords al cerrar y resumen mensual', () => {
  it('da XP por récord una vez por ejercicio y lo cuenta en el mes', async () => {
    const { t, rows, items } = await chest();
    const only = items.map((i, k) => ({ ...i, skip: k !== 1 }));
    const ex = rows[1]!.exerciseId;
    const run = async (kg: number, at: string) => {
      const w = await startPrepared(db, profileId, t.id, only, false);
      for (const s of (await workoutsRepo.listSets(db, w.id)).filter((x) => x.exerciseId === ex)) {
        await workoutsRepo.updateSet(db, s.id, { repetitions: 10, weightKg: kg, completed: true });
      }
      await db.runAsync('UPDATE workouts SET started_at = ? WHERE id = ?', [at, w.id]);
      return finishWorkout(db, w.id, new Date(at));
    };
    const r1 = await run(40, '2026-11-10T23:00:00.000Z');
    expect(r1.records).toEqual([]); // primera vez: no hay récord previo
    const r2 = await run(45, '2026-12-01T23:00:00.000Z');
    expect(r2.records).toHaveLength(1);
    expect(r2.records[0]!.xp).toBe(15);
    const r3 = await run(42.5, '2026-12-08T23:00:00.000Z');
    expect(r3.records).toEqual([]);
    const months = await monthlyStats(db, profileId);
    expect(months.get('2026-12')!.records).toBe(1);
    expect(months.get('2026-12')!.sessions).toBe(2);
    expect(months.get('2026-11')!.records).toBe(0);
  });
});
