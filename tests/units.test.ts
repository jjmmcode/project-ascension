/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { workoutsRepo } from '@/database/repositories/workouts';
import { templatesRepo } from '@/database/repositories/templates';
import { ensureDefaultPlan, startFromTemplate, suggestionFor } from '@/services/plan';
import { bicepsPoundsToKg, getUnits, isFreeWeightBiceps } from '@/services/barbell';
import { fromUnit, LB_IN_KG, suggestionInUnit, toUnit } from '@/features/training/units';

describe('kg y lb', () => {
  it('convierte ida y vuelta sin perder el número anotado', () => {
    expect(fromUnit(50, 'lb')).toBeCloseTo(22.6796, 4);
    expect(toUnit(fromUnit(50, 'lb'), 'lb')).toBeCloseTo(50, 5);
    expect(toUnit(fromUnit(52.5, 'lb'), 'lb')).toBeCloseTo(52.5, 5);
    expect(toUnit(22.5, 'kg')).toBe(22.5);
    expect(suggestionInUnit(24.7, 'lb')).toBe(54.5);
  });

  it('bíceps con peso libre sí; máquinas no', () => {
    expect(isFreeWeightBiceps('ek-0211')).toBe(true); // curl con barra
    expect(isFreeWeightBiceps('ek-0223')).toBe(true); // curl alterno con mancuernas
    expect(isFreeWeightBiceps('ek-0253')).toBe(false); // curl en máquina
    expect(isFreeWeightBiceps('ek-0236')).toBe(false); // predicador en máquina
    expect(isFreeWeightBiceps('ek-0042')).toBe(false); // press de banca
  });

  it('migración: pasa a kg los bíceps anotados en lb, deja la unidad en lb y no toca máquinas', async () => {
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId);
    await db.runAsync(`DELETE FROM settings WHERE key = 'update.2026-12-01c.bicepsLb'`, []);
    const back = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Bíceps y espalda')!;
    const w = await startFromTemplate(db, profileId, back.id);
    const sets = await workoutsRepo.listSets(db, w.id);
    const curl = sets.find((s) => s.exerciseId === 'ek-0211')!;
    const machine = sets.find((s) => s.exerciseId === 'ek-0253')!;
    await workoutsRepo.updateSet(db, curl.id, { repetitions: 10, weightKg: 50, completed: true });
    await workoutsRepo.updateSet(db, machine.id, { repetitions: 12, weightKg: 30, completed: true });
    const r = await bicepsPoundsToKg(db, profileId);
    expect(r?.exercises).toEqual(['ek-0211']);
    const after = await workoutsRepo.listSets(db, w.id);
    expect(after.find((s) => s.id === curl.id)!.weightKg).toBeCloseTo(22.6796, 4);
    expect(after.find((s) => s.id === machine.id)!.weightKg).toBe(30);
    expect(await getUnits(db, profileId)).toEqual({ 'ek-0211': 'lb' });
    expect(await bicepsPoundsToKg(db, profileId)).toBeNull();
    db.close();
  });

  it('en lb la sugerencia sube de a 5 lb y cae en múltiplos de 2,5 lb', () => {
    const last = Array.from({ length: 4 }, (_, i) => ({ repetitions: 10, weightKg: 50 * LB_IN_KG, setNumber: i + 1 })) as never;
    const s = suggestionFor('ek-0211', '10', last, 'lb');
    expect(s?.kind).toBe('increase');
    if (s?.kind === 'increase') expect(s.toKg / LB_IN_KG).toBeCloseTo(55, 3);
  });
});

describe('corrección 11-12: peso muerto rumano y curl con barra en lb', () => {
  it('convierte solo las series en kg, salta las ya convertidas el 01-12 y no toca la sesión en curso', async () => {
    const { poundsFix20261211 } = jest.requireActual('@/services/barbell');
    const db = createTestDb();
    await migrate(db);
    const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 175 })).id;
    await ensureDefaultPlan(db, profileId);
    await db.runAsync(`DELETE FROM settings WHERE key LIKE 'update.2026-12-%'`, []);
    const back = (await templatesRepo.list(db, profileId)).find((t) => t.name === 'Bíceps y espalda')!;

    // Sesión vieja (antes de la corrección de bíceps): el curl ya se convirtió el 01-12
    const old = await startFromTemplate(db, profileId, back.id);
    const oldCurl = (await workoutsRepo.listSets(db, old.id)).find((s) => s.exerciseId === 'ek-0211')!;
    await workoutsRepo.updateSet(db, oldCurl.id, { repetitions: 10, weightKg: 50, completed: true });
    await db.runAsync(`UPDATE workouts SET status = 'completed', started_at = '2026-11-25T22:00:00.000Z' WHERE id = ?`, [old.id]);
    await bicepsPoundsToKg(db, profileId);
    await db.runAsync(`UPDATE settings SET updated_at = '2026-12-01T12:00:00.000Z' WHERE key = 'update.2026-12-01c.bicepsLb'`, []);
    await db.runAsync(`UPDATE settings SET value = '{}' WHERE key = 'units.byExercise'`, []); // el usuario volvió a kg

    // Sesión posterior anotada en kg por error (curl y rumano con el número de libras)
    const mid = await startFromTemplate(db, profileId, back.id);
    const midCurl = (await workoutsRepo.listSets(db, mid.id)).find((s) => s.exerciseId === 'ek-0211')!;
    await workoutsRepo.updateSet(db, midCurl.id, { repetitions: 10, weightKg: 60, completed: true });
    const rdlId = 'ek-0118';
    await db.runAsync(
      `INSERT INTO workout_sets (id, workout_id, exercise_id, set_number, repetitions, weight_kg, completed) VALUES ('rdl1', ?, ?, 1, 12, 60, 1)`,
      [mid.id, rdlId],
    ).catch(async () => {
      await db.runAsync(`INSERT OR IGNORE INTO exercises (id, name, primary_muscle, load_mode, created_at, updated_at) VALUES (?, 'RDL', 'hamstrings', 'external', '', '')`, [rdlId]);
      await db.runAsync(`INSERT INTO workout_sets (id, workout_id, exercise_id, set_number, repetitions, weight_kg, completed) VALUES ('rdl1', ?, ?, 1, 12, 60, 1)`, [mid.id, rdlId]);
    });
    await db.runAsync(`UPDATE workouts SET status = 'completed', started_at = '2026-12-05T22:00:00.000Z' WHERE id = ?`, [mid.id]);

    // Sesión en curso (ya en lb): no se toca
    const now = await startFromTemplate(db, profileId, back.id);
    const nowCurl = (await workoutsRepo.listSets(db, now.id)).find((s) => s.exerciseId === 'ek-0211')!;
    await workoutsRepo.updateSet(db, nowCurl.id, { repetitions: 10, weightKg: 27.2155, completed: true });

    const r = await poundsFix20261211(db, profileId);
    expect([...r.exercises].sort()).toEqual(['ek-0118', 'ek-0211']);
    const w = (id: string) => db.getFirstAsync<{ weight_kg: number }>('SELECT weight_kg FROM workout_sets WHERE id = ?', [id]);
    expect((await w(oldCurl.id))!.weight_kg).toBeCloseTo(22.6796, 4); // no se convierte dos veces
    expect((await w(midCurl.id))!.weight_kg).toBeCloseTo(27.2155, 4);
    expect((await w('rdl1'))!.weight_kg).toBeCloseTo(27.2155, 4);
    expect((await w(nowCurl.id))!.weight_kg).toBeCloseTo(27.2155, 4);
    const units = await getUnits(db, profileId);
    expect(units['ek-0118']).toBe('lb');
    expect(units['ek-0211']).toBe('lb');
    expect(await poundsFix20261211(db, profileId)).toBeNull();
    db.close();
  });
});
