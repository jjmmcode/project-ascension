/**
 * Nutrición (Fase 3): totales diarios desde Health Connect (lo que escribe Fitia) o manuales,
 * mantenimiento real con el peso, InBody mensual y datos para el atributo VIT.
 */
import type { Db } from '@/database/types';
import { newId } from '@/database/ids';
import { bodyMetricsRepo, type BodyMetric } from '@/database/repositories/bodyMetrics';
import { settingsRepo } from '@/database/repositories/settings';
import { localDateKey, nowIso } from '@/lib/time';
import { addDays, aggregateDays, dateRange, type HcNutrition, type HcWater, type HcWeight } from '@/features/nutrition/aggregate';
import { profilesRepo } from '@/database/repositories/profiles';
import {
  bmrMifflinMale,
  estimateMaintenance,
  isPartialDay,
  suggestedTarget,
  type MaintenanceEstimate,
  type MaintenanceProgress,
  type WeighIn,
} from '@/features/nutrition/maintenance';
import { compareInBody, type InBodyComparison } from '@/features/nutrition/inbody';
import {
  CONFIRMED_DAYS_KEY,
  confirmedDaysSchema,
  DEFAULT_TARGETS,
  HEALTH_CONNECT_KEY,
  healthConnectStateSchema,
  manualDaySchema,
  NUTRITION_TARGETS_KEY,
  nutritionTargetsSchema,
  type HealthConnectState,
  type ManualDay,
  type NutritionTargets,
} from '@/features/nutrition/schema';

/** Fuente de datos (Health Connect en el teléfono; un doble en las pruebas). */
export interface HealthSource {
  readNutrition(startIso: string, endIso: string): Promise<HcNutrition[]>;
  readHydration(startIso: string, endIso: string): Promise<HcWater[]>;
  readWeights(startIso: string, endIso: string): Promise<HcWeight[]>;
}

export interface NutritionDay {
  localDate: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
  waterMl: number | null;
  meals: number;
  source: 'health_connect' | 'manual';
  syncedAt: string | null;
}

interface DayRow {
  local_date: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  water_ml: number | null;
  meals: number;
  source: 'health_connect' | 'manual';
  synced_at: string | null;
}
const mapDay = (r: DayRow): NutritionDay => ({
  localDate: r.local_date,
  kcal: r.kcal,
  proteinG: r.protein_g,
  carbsG: r.carbs_g,
  fatG: r.fat_g,
  fiberG: r.fiber_g,
  waterMl: r.water_ml,
  meals: r.meals,
  source: r.source,
  syncedAt: r.synced_at,
});

export async function listDays(db: Db, profileId: string, from?: string, to?: string): Promise<NutritionDay[]> {
  const rows = await db.getAllAsync<DayRow>(
    `SELECT * FROM nutrition_days WHERE profile_id = ? AND local_date >= ? AND local_date <= ? ORDER BY local_date ASC`,
    [profileId, from ?? '0000-00-00', to ?? '9999-99-99'],
  );
  return rows.map(mapDay);
}

async function upsertDay(
  db: Db,
  profileId: string,
  d: Omit<NutritionDay, 'syncedAt'>,
  syncedAt: string | null,
): Promise<void> {
  const now = nowIso();
  await db.runAsync(
    `INSERT INTO nutrition_days (id, profile_id, local_date, kcal, protein_g, carbs_g, fat_g, fiber_g, water_ml, meals, source, synced_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, local_date) DO UPDATE SET
       kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
       fiber_g = excluded.fiber_g, water_ml = excluded.water_ml, meals = excluded.meals, source = excluded.source,
       synced_at = excluded.synced_at, updated_at = excluded.updated_at`,
    [newId(), profileId, d.localDate, d.kcal, d.proteinG, d.carbsG, d.fatG, d.fiberG, d.waterMl, d.meals, d.source, syncedAt, now, now],
  );
}

/** Registro manual de un día (reemplaza lo que hubiera ese día). */
export async function saveManualDay(db: Db, profileId: string, input: ManualDay): Promise<void> {
  const m = manualDaySchema.parse(input);
  await upsertDay(
    db,
    profileId,
    { localDate: m.localDate, kcal: Math.round(m.kcal), proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG, fiberG: null, waterMl: null, meals: 0, source: 'manual' },
    null,
  );
}

export async function deleteDay(db: Db, profileId: string, localDate: string): Promise<void> {
  await db.runAsync('DELETE FROM nutrition_days WHERE profile_id = ? AND local_date = ?', [profileId, localDate]);
}

export const SYNC_DAYS = 30;

export interface SyncResult {
  daysUpdated: number;
  daysRemoved: number;
  weightsImported: number;
  weightsRemoved: number;
  syncedAt: string;
}

/**
 * Sincroniza los últimos `days` días. Cada día se recalcula completo con todo lo que hay en
 * Health Connect (idempotente: repetir la sincronización no cambia nada; editar o borrar una
 * comida en Fitia se refleja sin duplicar). Health Connect manda sobre el registro manual.
 */
export async function syncHealthConnect(
  db: Db,
  profileId: string,
  source: HealthSource,
  now: Date = new Date(),
  days: number = SYNC_DAYS,
): Promise<SyncResult> {
  const today = localDateKey(now);
  const firstDay = addDays(today, -(days - 1));
  // Se lee un día de más hacia atrás y solo se escriben los días completos de la ventana.
  const startIso = new Date(now.getTime() - (days + 1) * 86_400_000).toISOString();
  const endIso = now.toISOString();
  const [nutrition, water, weights] = await Promise.all([
    source.readNutrition(startIso, endIso),
    source.readHydration(startIso, endIso).catch(() => [] as HcWater[]),
    source.readWeights(startIso, endIso).catch(() => [] as HcWeight[]),
  ]);
  const totals = aggregateDays(nutrition, water);
  const existing = new Map((await listDays(db, profileId, firstDay, today)).map((d) => [d.localDate, d]));
  const syncedAt = nowIso();
  let daysUpdated = 0;
  let daysRemoved = 0;
  for (const key of dateRange(firstDay, today)) {
    const t = totals.get(key);
    const cur = existing.get(key);
    if (t && t.meals > 0) {
      const next = {
        localDate: key,
        kcal: t.kcal,
        proteinG: t.proteinG,
        carbsG: t.carbsG,
        fatG: t.fatG,
        fiberG: t.fiberG,
        waterMl: t.waterMl || null,
        meals: t.meals,
        source: 'health_connect' as const,
      };
      const same =
        cur &&
        cur.source === 'health_connect' &&
        cur.kcal === next.kcal &&
        cur.proteinG === next.proteinG &&
        cur.carbsG === next.carbsG &&
        cur.fatG === next.fatG &&
        cur.meals === next.meals &&
        (cur.waterMl ?? null) === next.waterMl;
      await upsertDay(db, profileId, next, syncedAt);
      if (!same) daysUpdated++;
    } else if (cur?.source === 'health_connect') {
      // Las comidas de ese día se borraron en Fitia
      await deleteDay(db, profileId, key);
      daysRemoved++;
    }
  }
  let weightsImported = 0;
  for (const w of weights) {
    if (await bodyMetricsRepo.upsertExternalWeight(db, profileId, w.id, w.time, w.kg, `Health Connect · ${w.origin}`)) weightsImported++;
  }
  const weightsRemoved = await bodyMetricsRepo.pruneExternalWeights(db, profileId, startIso, endIso, weights.map((w) => w.id));
  await setHealthConnectState(db, profileId, { connected: true, lastSyncAt: syncedAt });
  return { daysUpdated, daysRemoved, weightsImported, weightsRemoved, syncedAt };
}

export async function getTargets(db: Db, profileId: string): Promise<NutritionTargets> {
  return (await settingsRepo.get(db, profileId, NUTRITION_TARGETS_KEY, nutritionTargetsSchema)) ?? DEFAULT_TARGETS;
}
export async function setTargets(db: Db, profileId: string, t: NutritionTargets): Promise<void> {
  await settingsRepo.set(db, profileId, NUTRITION_TARGETS_KEY, nutritionTargetsSchema, t);
}
export async function getHealthConnectState(db: Db, profileId: string): Promise<HealthConnectState> {
  return (await settingsRepo.get(db, profileId, HEALTH_CONNECT_KEY, healthConnectStateSchema)) ?? { connected: false, lastSyncAt: null };
}
export async function setHealthConnectState(db: Db, profileId: string, s: HealthConnectState): Promise<void> {
  await settingsRepo.set(db, profileId, HEALTH_CONNECT_KEY, healthConnectStateSchema, s);
}

export interface InBodyInput {
  measuredAt: string;
  weightKg: number | null;
  bodyFatPercentage: number | null;
  skeletalMuscleKg: number | null;
  bodyFatKg: number | null;
}
export async function logInBody(db: Db, profileId: string, input: InBodyInput): Promise<BodyMetric> {
  return bodyMetricsRepo.create(db, profileId, { ...input, source: 'inbody' });
}

/** Un día cuenta como registrado si trae comidas (Health Connect) o es manual con kcal. */
export const isLogged = (d: NutritionDay) => (d.source === 'manual' ? d.kcal > 0 : d.meals > 0);

/** Pesos confirmados por día local (para el mantenimiento y VIT). */
export async function weighIns(db: Db, profileId: string): Promise<WeighIn[]> {
  return (await bodyMetricsRepo.list(db, profileId))
    .filter((m) => m.weightKg != null && m.dataStatus === 'confirmed')
    .map((m) => ({ localDate: localDateKey(new Date(m.measuredAt)), kg: m.weightKg! }));
}

/** Días confirmados como completos aunque tengan pocas kcal. */
export async function getConfirmedDays(db: Db, profileId: string): Promise<string[]> {
  return (await settingsRepo.get(db, profileId, CONFIRMED_DAYS_KEY, confirmedDaysSchema)) ?? [];
}
/** Marca o desmarca un día con pocas kcal como completo (cuenta para el mantenimiento). */
export async function toggleConfirmedDay(db: Db, profileId: string, localDate: string): Promise<void> {
  const cur = await getConfirmedDays(db, profileId);
  const next = cur.includes(localDate) ? cur.filter((d) => d !== localDate) : [...cur, localDate].sort().slice(-120);
  await settingsRepo.set(db, profileId, CONFIRMED_DAYS_KEY, confirmedDaysSchema, next);
}

export interface NutritionView {
  today: string;
  /** Días con registro que parecen incompletos y no están confirmados. */
  partialDays: string[];
  confirmedDays: string[];
  /** Metabolismo basal (Mifflin-St Jeor) si hay altura y año de nacimiento. */
  bmr: number | null;
  todayDay: NutritionDay | null;
  week: NutritionDay[];
  targets: NutritionTargets;
  maintenance: MaintenanceEstimate | null;
  progress: MaintenanceProgress;
  suggestion: { kcal: number; deficit: number; weeklyKg: number; floored: boolean } | null;
  weight: { latest: number | null; avg7: number | null; avgPrev7: number | null };
  inbody: { latest: BodyMetric | null; comparison: InBodyComparison | null; count: number };
  healthConnect: HealthConnectState;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export async function loadNutritionView(db: Db, profileId: string, now: Date = new Date()): Promise<NutritionView> {
  const today = localDateKey(now);
  const [all, targets, weights, metrics, hc, confirmed, profile] = await Promise.all([
    listDays(db, profileId, addDays(today, -60), today),
    getTargets(db, profileId),
    weighIns(db, profileId),
    bodyMetricsRepo.list(db, profileId),
    getHealthConnectState(db, profileId),
    getConfirmedDays(db, profileId),
    profilesRepo.getById(db, profileId),
  ]);
  const inWeights = (from: string, to: string) => weights.filter((w) => w.localDate >= from && w.localDate <= to).map((w) => w.kg);
  const avg7 = avg(inWeights(addDays(today, -6), today));
  const avgPrev7 = avg(inWeights(addDays(today, -13), addDays(today, -7)));
  const latestWeight = [...metrics].reverse().find((m) => m.weightKg != null)?.weightKg ?? null;
  const age = profile?.birthYear ? now.getFullYear() - profile.birthYear : null;
  const bmrRaw = bmrMifflinMale(avg7 ?? latestWeight, profile?.heightCm ?? null, age);
  const bmr = bmrRaw != null ? Math.round(bmrRaw) : null;
  const partialOf = (d: NutritionDay) =>
    d.localDate !== today && isLogged(d) && isPartialDay(d.kcal, targets.kcal) && !confirmed.includes(d.localDate);
  const partialDays = all.filter(partialOf).map((d) => d.localDate);
  const { estimate, progress } = estimateMaintenance(
    all.map((d) => ({ localDate: d.localDate, kcal: d.kcal, logged: isLogged(d), partial: partialOf(d) })),
    weights,
    today,
    bmr,
  );
  const weightNow = avg7 ?? latestWeight;
  const inbodies = metrics.filter((m) => m.source === 'inbody');
  const latestIb = inbodies[inbodies.length - 1] ?? null;
  const prevIb = inbodies[inbodies.length - 2] ?? null;
  return {
    today,
    partialDays,
    confirmedDays: confirmed,
    bmr,
    todayDay: all.find((d) => d.localDate === today) ?? null,
    week: all.filter((d) => d.localDate >= addDays(today, -6)).reverse(),
    targets,
    maintenance: estimate,
    progress,
    suggestion:
      estimate && !estimate.implausible && weightNow ? suggestedTarget(estimate.tdee, weightNow, targets.lossRatePct, bmr) : null,
    weight: { latest: latestWeight, avg7, avgPrev7 },
    inbody: { latest: latestIb, comparison: latestIb && prevIb ? compareInBody(prevIb, latestIb) : null, count: inbodies.length },
    healthConnect: hc,
  };
}

/** Datos de nutrición para el atributo VIT. */
export async function loadVitalityInput(db: Db, profileId: string) {
  const [days, targets, weights, metrics] = await Promise.all([
    listDays(db, profileId),
    getTargets(db, profileId),
    weighIns(db, profileId),
    bodyMetricsRepo.list(db, profileId),
  ]);
  return {
    days: days.map((d) => ({ localDate: d.localDate, kcal: d.kcal, proteinG: d.proteinG, logged: isLogged(d) })),
    targets: { kcal: targets.kcal, proteinG: targets.proteinG },
    weighDays: [...new Set(weights.map((w) => w.localDate))],
    inbody: metrics.filter((m) => m.source === 'inbody').map((m) => m.measuredAt),
  };
}
