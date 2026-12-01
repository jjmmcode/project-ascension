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
