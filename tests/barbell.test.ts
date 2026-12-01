/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { workoutsRepo } from '@/database/repositories/workouts';
import { templatesRepo } from '@/database/repositories/templates';
import { ensureDefaultPlan, startFromTemplate } from '@/services/plan';
import { BARBELL_CURLS, barFor, curlsAsTotal, exerciseUsesBar, getBarWeights, migrateBarbellPlates, revertBarbellOutsidePresses, setBarWeight } from '@/services/barbell';
import { getLibraryExercise } from '@/features/exercises/library';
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
    // Curl con barra: barras fijas → por defecto se anota el total; se puede activar a mano
    expect(exerciseUsesBar('ek-0211')).toBe(true);
    expect(barFor({}, 'ek-0211')).toBeNull();
    expect(barFor({ 'ek-0211': 10 }, 'ek-0211')).toBe(10);
    expect(barFor({ 'ek-0042': 0 }, 'ek-0042')).toBeNull();
  });

  it('01-12: resta la barra sumada por error fuera de los press; los press y los ajustes del usuario no se tocan', async () => {
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId);
    await db.runAsync(`DELETE FROM settings WHERE key = 'update.2026-12-01.barbellRevert'`, []);
    const back = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Bíceps y espalda')!;
    const chest = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Pecho y tríceps')!;
    const w = await startFromTemplate(db, profileId, back.id);
    await db.runAsync('UPDATE workouts SET status = ? WHERE id = ?', ['completed', w.id]);
    const w2 = await startFromTemplate(db, profileId, chest.id);
    const curl = (await workoutsRepo.listSets(db, w.id)).find((s) => s.exerciseId === 'ek-0211');
    const bench = (await workoutsRepo.listSets(db, w2.id)).find((s) => s.exerciseId === 'ek-0042')!;
    expect(curl).toBeDefined();
    await workoutsRepo.updateSet(db, curl!.id, { repetitions: 10, weightKg: 70, completed: true }); // 50 anotado + 20 por error
    await workoutsRepo.updateSet(db, bench.id, { repetitions: 8, weightKg: 55, completed: true });
    const r = await revertBarbellOutsidePresses(db, profileId);
    expect(r?.exercises).toContain('ek-0211');
    expect(r?.exercises).not.toContain('ek-0042');
    expect((await workoutsRepo.listSets(db, w.id)).find((s) => s.id === curl!.id)!.weightKg).toBe(50);
    expect((await workoutsRepo.listSets(db, w2.id)).find((s) => s.id === bench.id)!.weightKg).toBe(55);
    expect(await revertBarbellOutsidePresses(db, profileId)).toBeNull();
    db.close();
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

  it('01-12 (b): todos los curl pasan a peso total y se corrige el que tenía barra elegida a mano', async () => {
    for (const id of BARBELL_CURLS) expect(getLibraryExercise(id)?.equipment).toContain('barbell');
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId); // marca las tres migraciones
    await db.runAsync(`DELETE FROM settings WHERE key = 'update.2026-12-01b.curlsTotal'`, []);
    const back = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Bíceps y espalda')!;
    const w = await startFromTemplate(db, profileId, back.id);
    const curl = (await workoutsRepo.listSets(db, w.id)).find((s) => s.exerciseId === 'ek-0211')!;
    await workoutsRepo.updateSet(db, curl.id, { repetitions: 10, weightKg: 70, completed: true });
    // El usuario eligió «barra de 10 kg» antes de la corrección: esa corrección lo saltó
    await setBarWeight(db, profileId, 'ek-0211', 10);
    await setBarWeight(db, profileId, 'ek-0042', 20);
    const r = await curlsAsTotal(db, profileId);
    expect(r).toEqual({ sets: 1, exercises: ['ek-0211'] });
    expect((await workoutsRepo.listSets(db, w.id)).find((s) => s.id === curl.id)!.weightKg).toBe(50);
    expect(await getBarWeights(db, profileId)).toEqual({ 'ek-0042': 20 });
    expect(barFor(await getBarWeights(db, profileId), 'ek-0211')).toBeNull();
    expect(await curlsAsTotal(db, profileId)).toBeNull();
    db.close();
  });
});
