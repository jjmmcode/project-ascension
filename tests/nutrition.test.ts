/**
 * @jest-environment node
 */
import { createTestDb } from './helpers/nodeDb';
import { migrate, profilesRepo } from '@/database';
import { bodyMetricsRepo } from '@/database/repositories/bodyMetrics';
import { aggregateDays, type HcNutrition, type HcWeight } from '@/features/nutrition/aggregate';
import {
  bmrMifflinMale,
  estimateMaintenance,
  isPartialDay,
  slopePerDay,
  suggestedTarget,
  type IntakeDay,
  type WeighIn,
} from '@/features/nutrition/maintenance';
import { settingsRepo } from '@/database/repositories/settings';
import { m014SafeKcalTarget } from '@/database/migrations/014_safe_kcal_target';
import { NUTRITION_TARGETS_KEY } from '@/features/nutrition/schema';
import { z } from 'zod';
import { compareInBody } from '@/features/nutrition/inbody';
import { computeAttributes, vitalityEvents, type AttributeInput } from '@/features/attributes/engine';
import { totalXpForLevel } from '@/features/progression/leveling';
import { addDays } from '@/features/nutrition/aggregate';
import {
  getHealthConnectState,
  listDays,
  loadNutritionView,
  logInBody,
  saveManualDay,
  syncHealthConnect,
  type HealthSource,
} from '@/services/nutrition';
import { exportBackup } from '@/services/backup';

/** Comidas de Fitia del 21 dic (capturas de Health Connect), en hora de Santiago (UTC-3). */
const meal = (id: string, local: string, kcal: number, p: number, c: number, f: number): HcNutrition => ({
  id,
  startTime: new Date(`${local}-03:00`).toISOString(),
  kcal,
  proteinG: p,
  carbsG: c,
  fatG: f,
  fiberG: 0,
  origin: 'com.fitia',
});
const DEC21 = [
  meal('b', '2026-12-21T08:00:00', 749, 41.103, 56.806, 40.272),
  meal('s', '2026-12-21T10:30:00', 190, 24.102, 11.4, 4.2),
  meal('l', '2026-12-21T14:00:00', 1102, 48.123, 104.661, 53.734),
  meal('d', '2026-12-21T20:23:00', 320, 32.614, 36.198, 5.119),
];

const fake = (nutrition: HcNutrition[], weights: HcWeight[] = []): HealthSource => ({
  readNutrition: async () => nutrition,
  readHydration: async () => [],
  readWeights: async () => weights,
});

async function setup() {
  const db = createTestDb();
  await migrate(db);
  const profileId = (await profilesRepo.create(db, { displayName: 'Test', heightCm: 177 })).id;
  return { db, profileId };
}

describe('agregación por día', () => {
  it('suma las comidas del 21 dic igual que Fitia (2.361 kcal) y agrupa por día local', () => {
    const late = meal('x', '2026-12-21T23:30:00', 100, 10, 0, 0); // 02:30Z del 22, sigue siendo 21 en Santiago
    const days = aggregateDays([...DEC21, late, DEC21[0]!]); // el repetido no cuenta dos veces
    const d = days.get('2026-12-21')!;
    expect(d.kcal).toBe(2461);
    expect(d.meals).toBe(5);
    expect(d.proteinG).toBeCloseTo(155.9, 1);
    expect(days.size).toBe(1);
    expect(aggregateDays(DEC21).get('2026-12-21')!.kcal).toBe(2361);
  });
});

describe('sincronización con Health Connect', () => {
  it('es idempotente, refleja ediciones y borrados, y manda sobre el registro manual', async () => {
    const { db, profileId } = await setup();
    const now = new Date('2026-12-21T23:50:00-03:00');
    await saveManualDay(db, profileId, { localDate: '2026-12-21', kcal: 2000, proteinG: 100, carbsG: 200, fatG: 60 });
    await saveManualDay(db, profileId, { localDate: '2026-12-20', kcal: 2100, proteinG: 150, carbsG: 200, fatG: 60 });

    const r1 = await syncHealthConnect(db, profileId, fake(DEC21), now);
    expect(r1.daysUpdated).toBe(1);
    let days = await listDays(db, profileId);
    expect(days.find((d) => d.localDate === '2026-12-21')).toMatchObject({ kcal: 2361, meals: 4, source: 'health_connect' });
    // el día 20 solo tenía registro manual: se conserva
    expect(days.find((d) => d.localDate === '2026-12-20')).toMatchObject({ kcal: 2100, source: 'manual' });

    // repetir no cambia nada
    const r2 = await syncHealthConnect(db, profileId, fake(DEC21), now);
    expect(r2.daysUpdated).toBe(0);
    expect((await listDays(db, profileId)).length).toBe(2);

    // edito la cena en Fitia (320 → 500): se recalcula, sin duplicar
    const edited = [...DEC21.slice(0, 3), meal('d', '2026-12-21T20:23:00', 500, 40, 50, 10)];
    await syncHealthConnect(db, profileId, fake(edited), now);
    days = await listDays(db, profileId);
    expect(days.find((d) => d.localDate === '2026-12-21')!.kcal).toBe(2541);

    // borro todas las comidas del día en Fitia: el día desaparece
    const r3 = await syncHealthConnect(db, profileId, fake([]), now);
    expect(r3.daysRemoved).toBe(1);
    expect((await listDays(db, profileId)).map((d) => d.localDate)).toEqual(['2026-12-20']);
    expect((await getHealthConnectState(db, profileId)).connected).toBe(true);
    expect((await exportBackup(db, now)).tables.nutrition_days?.length).toBe(1);
    db.close();
  });

  it('importa pesos sin duplicar y borra los que ya no existen', async () => {
    const { db, profileId } = await setup();
    const now = new Date('2026-12-21T12:00:00-03:00');
    const w1 = { id: 'w1', time: '2026-12-20T11:00:00.000Z', kg: 86.7, origin: 'com.fitia' };
    const w2 = { id: 'w2', time: '2026-12-21T11:00:00.000Z', kg: 86.4, origin: 'com.fitia' };
    expect((await syncHealthConnect(db, profileId, fake([], [w1, w2]), now)).weightsImported).toBe(2);
    expect((await syncHealthConnect(db, profileId, fake([], [w1, w2]), now)).weightsImported).toBe(0);
    expect((await bodyMetricsRepo.list(db, profileId)).length).toBe(2);
    const r = await syncHealthConnect(db, profileId, fake([], [w1]), now);
    expect(r.weightsRemoved).toBe(1);
    const left = await bodyMetricsRepo.list(db, profileId);
    expect(left.map((m) => m.weightKg)).toEqual([86.7]);
    expect(left[0]!.source).toBe('import');
    db.close();
  });
});

describe('mantenimiento real', () => {
  const today = '2026-12-29';
  const days = (n: number, kcal: number): IntakeDay[] =>
    Array.from({ length: n }, (_, i) => ({ localDate: addDays(today, -1 - i), kcal, logged: true }));
  const weights = (n: number, start: number, perDay: number): WeighIn[] =>
    Array.from({ length: n }, (_, i) => ({ localDate: addDays(today, -n + i), kg: start + perDay * i }));

  it('pide más datos si faltan días o pesajes', () => {
    const r = estimateMaintenance(days(5, 2400), weights(3, 87, 0), today);
    expect(r.estimate).toBeNull();
    expect(r.progress).toMatchObject({ loggedDays: 5, weighDays: 3 });
  });

  it('comer 2.680 kcal con el peso estable = mantenimiento 2.680', () => {
    const r = estimateMaintenance(days(28, 2680), weights(28, 86.7, 0), today);
    expect(r.estimate!.tdee).toBe(2680);
    expect(r.estimate!.confidence).toBe('alta');
  });

  it('bajar 0,5 kg/semana comiendo 2.300 kcal = mantenimiento ≈ 2.850', () => {
    const r = estimateMaintenance(days(28, 2300), weights(28, 87, -0.5 / 7), today);
    expect(r.estimate!.tdee).toBe(2850);
    expect(r.estimate!.weeklyChangeKg).toBeCloseTo(-0.5, 2);
  });

  it('el ruido de agua (±0,6 kg alternos) apenas mueve la pendiente', () => {
    const noisy = weights(28, 86.7, 0).map((w, i) => ({ ...w, kg: w.kg + (i % 2 ? 0.6 : -0.6) }));
    expect(Math.abs(slopePerDay(noisy) * 7)).toBeLessThan(0.05);
  });

  it('sugerencia: 0,5 %/semana a 86,7 kg ≈ 480 kcal de déficit; nunca más del 25 %', () => {
    expect(suggestedTarget(2800, 86.7, 0.5)).toMatchObject({ kcal: 2320, deficit: 480 });
    expect(suggestedTarget(2000, 86.7, 1).deficit).toBe(500);
  });

  it('caso 30 dic: días a medias (626 kcal) se descartan y no hunden el mantenimiento', () => {
    expect(isPartialDay(626, 2330)).toBe(true);
    expect(isPartialDay(2092, 2330)).toBe(false);
    // Con una meta mal puesta (1.250) la referencia sigue siendo 1.500: 626 sigue siendo incompleto.
    expect(isPartialDay(626, 1250)).toBe(true);
    const full = days(20, 2300);
    const partial = Array.from({ length: 8 }, (_, i) => ({ localDate: addDays(today, -21 - i), kcal: 600, logged: true, partial: true }));
    const r = estimateMaintenance([...full, ...partial], weights(28, 86.7, 0), today);
    expect(r.estimate!.avgIntake).toBe(2300);
    expect(r.estimate!.partialDays).toBe(8);
  });

  it('un mantenimiento por debajo del basal × 1,2 se marca como imposible', () => {
    const bmr = bmrMifflinMale(86.2, 177, 25)!;
    expect(Math.round(bmr)).toBe(1848);
    // Come 2.097 y "sube" 0,54 kg/semana → 1.510 kcal: imposible para 86 kg entrenando.
    const r = estimateMaintenance(days(22, 2097), weights(28, 86, 0.54 / 7), today, bmr);
    expect(r.estimate!.tdee).toBeLessThan(1600);
    expect(r.estimate!.implausible).toBe(true);
    const ok = estimateMaintenance(days(28, 2680), weights(28, 86.7, 0), today, bmr);
    expect(ok.estimate!.implausible).toBe(false);
  });

  it('con menos de 3 pesajes por semana la confianza es baja', () => {
    const sparse = weights(28, 86.7, 0).filter((_, i) => i % 4 === 0);
    const r = estimateMaintenance(days(28, 2400), sparse, today);
    expect(r.estimate!.confidence).toBe('baja');
  });

  it('la meta sugerida nunca baja de 1.500 kcal ni del basal', () => {
    expect(suggestedTarget(1510, 86.2, 0.75)).toMatchObject({ kcal: 1500, floored: true });
    expect(suggestedTarget(2300, 86.2, 1, 1848)).toMatchObject({ kcal: 1850, floored: true });
    expect(suggestedTarget(2800, 86.7, 0.5, 1848).floored).toBe(false);
  });
});

describe('migración v14: meta de kcal insegura', () => {
  it('una meta guardada de 1.250 vuelve a 2.330; una normal no se toca', async () => {
    const db = await createTestDb();
    await migrate(db);
    const a = await profilesRepo.create(db, { displayName: 'Joel', heightCm: 177, heightStatus: 'confirmed', timezone: 'America/Santiago' });
    const loose = z.object({ kcal: z.number() }).passthrough();
    await db.runAsync(
      `INSERT INTO settings (id, profile_id, key, value, updated_at) VALUES ('s1', ?, ?, ?, 'x')`,
      [a.id, NUTRITION_TARGETS_KEY, JSON.stringify({ kcal: 1250, proteinG: 200, carbsG: 236, fatG: 65, lossRatePct: 0.75 })],
    );
    for (const sql of m014SafeKcalTarget.statements) await db.execAsync(sql);
    expect((await settingsRepo.get(db, a.id, NUTRITION_TARGETS_KEY, loose))!.kcal).toBe(2330);
    expect((await settingsRepo.get(db, a.id, NUTRITION_TARGETS_KEY, loose))!.lossRatePct).toBe(0.75);
    db.close();
  });
});

describe('InBody', () => {
  const base = { measuredAt: '2026-12-01T12:00:00Z', weightKg: 86.7, bodyFatPercentage: 21, skeletalMuscleKg: 38, bodyFatKg: null };
  it('detecta pérdida de grasa con músculo estable', () => {
    const c = compareInBody(base, { measuredAt: '2026-12-31T12:00:00Z', weightKg: 84.7, bodyFatPercentage: 19, skeletalMuscleKg: 37.9, bodyFatKg: null });
    expect(c.verdict).toBe('good');
    expect(c.days).toBe(30);
    expect(c.fatKg).toBeCloseTo(-2.1, 1);
  });
  it('avisa si baja el músculo', () => {
    const c = compareInBody(base, { ...base, measuredAt: '2026-12-31T12:00:00Z', weightKg: 85.5, skeletalMuscleKg: 37.2 });
    expect(c.verdict).toBe('muscle_loss');
  });
  it('se guarda como medición inbody y aparece en la vista', async () => {
    const { db, profileId } = await setup();
    await logInBody(db, profileId, { measuredAt: '2026-11-20T12:00:00.000Z', weightKg: 86.7, bodyFatPercentage: 21, skeletalMuscleKg: 38, bodyFatKg: null });
    await logInBody(db, profileId, { measuredAt: '2026-12-20T12:00:00.000Z', weightKg: 85, bodyFatPercentage: 19.5, skeletalMuscleKg: 38.1, bodyFatKg: null });
    const v = await loadNutritionView(db, profileId, new Date('2026-12-21T12:00:00Z'));
    expect(v.inbody.count).toBe(2);
    expect(v.inbody.comparison?.verdict).toBe('good');
    expect(v.targets.kcal).toBe(2330);
    db.close();
  });
});

describe('atributo VIT', () => {
  const targets = { kcal: 2330, proteinG: 200 };
  const week = (kcal: number, p: number) =>
    Array.from({ length: 7 }, (_, i) => ({ localDate: addDays('2026-12-14', i), kcal, proteinG: p, logged: true }));

  it('días con proteína y kcal en rango, semana constante, pesajes e InBody', () => {
    const ev = vitalityEvents({ days: week(2300, 190), targets, weighDays: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], inbody: ['2026-12-18T12:00:00.000Z', '2026-12-25T12:00:00.000Z'] });
    const kinds = ev.map((e) => e.kind);
    expect(kinds.filter((k) => k === 'protein_day').length).toBe(7);
    expect(kinds.filter((k) => k === 'kcal_day').length).toBe(7);
    expect(kinds.filter((k) => k === 'nutrition_week').length).toBe(1);
    expect(kinds.filter((k) => k === 'weigh_week').length).toBe(1);
    expect(kinds.filter((k) => k === 'inbody').length).toBe(1); // el segundo, a 7 días, no cuenta
    // el punto del día se da cuando el día ya terminó (después de medianoche en Santiago)
    expect(ev.find((e) => e.kind === 'protein_day')!.at).toBe('2026-12-15T04:00:00.000Z');
  });

  it('sushi (2.361 kcal, 146 g proteína) cumple kcal pero no proteína', () => {
    const ev = vitalityEvents({ days: [{ localDate: '2026-12-21', kcal: 2361, proteinG: 146, logged: true }], targets, weighDays: [], inbody: [] });
    expect(ev.map((e) => e.kind)).toEqual(['kcal_day']);
  });

  it('VIT recibe puntos al subir de nivel y se pierde tras 6 semanas sin registrar', () => {
    const input = (now: string): AttributeInput => ({
      xpEvents: [{ amount: totalXpForLevel(2), at: '2026-12-21T20:00:00.000Z' }],
      workouts: [],
      gymDays: [1, 2, 4, 5],
      bodyweightKg: 86,
      now: new Date(now),
      nutrition: { days: week(2300, 190), targets, weighDays: [], inbody: [] },
    });
    const s = computeAttributes(input('2026-12-22T12:00:00.000Z'));
    expect(s.values.VIT).toBeGreaterThanOrEqual(2);
    const later = computeAttributes(input('2027-02-10T12:00:00.000Z'));
    expect(later.values.VIT).toBe(0);
    expect(later.points.find((p) => p.attr === 'VIT')!.recover).toMatch(/alimentación/);
  });
});
