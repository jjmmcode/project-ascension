/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { workoutsRepo } from '@/database/repositories/workouts';
import { templatesRepo } from '@/database/repositories/templates';
import { ensureDefaultPlan, startFromTemplate } from '@/services/plan';
import { searchOptions } from '@/features/training/exerciseOptions';

const order = (ids: string[]) => [...new Set(ids)];

describe('ordenar ejercicios', () => {
  it('reordena una sesión en curso y las series nuevas quedan con su ejercicio', async () => {
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId);
    const chest = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Pecho y tríceps')!;
    const w = await startFromTemplate(db, profileId, chest.id);
    const before = order((await workoutsRepo.listSets(db, w.id)).map((s) => s.exerciseId));
    const wanted = [...before].reverse();
    await workoutsRepo.setExerciseOrder(db, w.id, wanted);
    expect(order((await workoutsRepo.listSets(db, w.id)).map((s) => s.exerciseId))).toEqual(wanted);
    await workoutsRepo.addSet(db, w.id, wanted[0]!);
    const after = await workoutsRepo.listSets(db, w.id);
    expect(order(after.map((s) => s.exerciseId))).toEqual(wanted);
    db.close();
  });

  it('reordena una rutina sin chocar con la posición única', async () => {
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId);
    const chest = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Pecho y tríceps')!;
    const rows = await templatesRepo.exercises(db, chest.id);
    const wanted = rows.map((r) => r.id).reverse();
    await templatesRepo.setOrder(db, chest.id, wanted);
    expect((await templatesRepo.exercises(db, chest.id)).map((r) => r.id)).toEqual(wanted);
    db.close();
  });

  it('la extensión sobre la cabeza en polea aparece con «solo mi equipamiento»', () => {
    expect(searchOptions('sobre la cabeza polea', true).map((o) => o.ref.name)).toContain('Extensión de tríceps sobre la cabeza en polea');
  });
});
