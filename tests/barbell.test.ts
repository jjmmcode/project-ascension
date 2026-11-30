/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { workoutsRepo } from '@/database/repositories/workouts';
import { templatesRepo } from '@/database/repositories/templates';
import { ensureDefaultPlan, startFromTemplate } from '@/services/plan';
import { barFor, exerciseUsesBar, getBarWeights, migrateBarbellPlates, setBarWeight } from '@/services/barbell';
import { isBarLoaded, platesFromTotal, totalFromPlates } from '@/features/training/barbell';

describe('barra', () => {
  it('discos ↔ total', () => {
    expect(totalFromPlates(35, 20)).toBe(55);
    expect(platesFromTotal(55, 20)).toBe(35);
    expect(platesFromTotal(15, 20)).toBe(0);
    expect(totalFromPlates(null, 20)).toBeNull();
    expect(isBarLoaded(['bench', 'barbell'])).toBe(true);
    expect(isBarLoaded(['dumbbell'])).toBe(false);
  });

  it('press de banca, inclinado y declinado con barra suman la barra; mancuernas no', async () => {
    expect(exerciseUsesBar('ek-0042')).toBe(true);
    expect(exerciseUsesBar('ek-0043')).toBe(true);
    expect(exerciseUsesBar('ek-0051')).toBe(true);
    expect(exerciseUsesBar('ek-0061')).toBe(false);
    expect(barFor({}, 'ek-0042')).toBe(20);
    expect(barFor({ 'ek-0042': 15 }, 'ek-0042')).toBe(15);
    expect(barFor({}, 'ek-0061')).toBeNull();
  });

  it('migración única: suma 20 kg a las series con barra anotadas como discos', async () => {
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId); // corre la migración sin series: queda marcada
    // Simula series viejas: borra la marca para probar la migración con datos
    await db.runAsync(`DELETE FROM settings WHERE key = 'update.2026-11-30.barbellPlates'`, []);
    const chest = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Pecho y tríceps')!;
    const w = await startFromTemplate(db, profileId, chest.id);
    for (const s of await workoutsRepo.listSets(db, w.id)) {
      if (s.exerciseId === 'ek-0042') await workoutsRepo.updateSet(db, s.id, { repetitions: 8, weightKg: 35, completed: true });
      if (s.exerciseId === 'ek-0061') await workoutsRepo.updateSet(db, s.id, { repetitions: 10, weightKg: 20, completed: true });
    }
    const r = await migrateBarbellPlates(db, profileId);
    expect(r?.exercises).toEqual(['ek-0042']);
    const after = await workoutsRepo.listSets(db, w.id);
    expect(after.filter((s) => s.exerciseId === 'ek-0042').every((s) => s.weightKg === 55)).toBe(true);
    expect(after.filter((s) => s.exerciseId === 'ek-0061').every((s) => s.weightKg === 20)).toBe(true);
    // No se repite
    expect(await migrateBarbellPlates(db, profileId)).toBeNull();
    expect((await workoutsRepo.listSets(db, w.id)).find((s) => s.exerciseId === 'ek-0042')!.weightKg).toBe(55);
    await setBarWeight(db, profileId, 'ek-0042', 15);
    expect(await getBarWeights(db, profileId)).toEqual({ 'ek-0042': 15 });
    db.close();
  });
});
