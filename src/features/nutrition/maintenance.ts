/**
 * Mantenimiento real (gasto diario) estimado con lo que comes y cómo cambia tu peso.
 *
 * Método de balance energético («intake-balance»): gasto ≈ ingesta media − cambio de reservas.
 * - Ingesta: media de los días registrados de la ventana (los días sin registro no cuentan).
 * - Cambio de peso: pendiente por mínimos cuadrados de los pesajes (filtra el ruido de agua y sal
 *   mejor que comparar dos días sueltos).
 * - 7.700 kcal por kg de cambio de peso (aproximación clásica).
 * Hall y Chow (2011) mostraron que hacen falta pesajes durante >28 días para estimar la ingesta
 * con un margen de ±300 kcal/día; por eso la confianza sube con los días de datos.
 */
import { addDays } from './aggregate';

export const KCAL_PER_KG = 7700;
export const WINDOW_DAYS = 28;
export const MIN_LOGGED_DAYS = 10;
export const MIN_WEIGH_DAYS = 6;
export const MIN_SPAN_DAYS = 10;

export interface IntakeDay {
  localDate: string;
  kcal: number;
  logged: boolean;
}
export interface WeighIn {
  localDate: string;
  kg: number;
}

export type Confidence = 'baja' | 'media' | 'alta';

export interface MaintenanceEstimate {
  tdee: number;
  avgIntake: number;
  /** kg por semana (negativo = bajando). */
  weeklyChangeKg: number;
  weeklyChangePct: number;
  loggedDays: number;
  weighDays: number;
  spanDays: number;
  confidence: Confidence;
}

export interface MaintenanceProgress {
  loggedDays: number;
  weighDays: number;
  spanDays: number;
  needLogged: number;
  needWeigh: number;
  needSpan: number;
}

const round10 = (n: number) => Math.round(n / 10) * 10;
const dayIndex = (key: string) => Math.round(Date.parse(`${key}T12:00:00Z`) / 86_400_000);

/** Media por día de varios pesajes del mismo día. */
export function dailyWeights(weights: WeighIn[]): WeighIn[] {
  const by = new Map<string, number[]>();
  for (const w of weights) by.set(w.localDate, [...(by.get(w.localDate) ?? []), w.kg]);
  return [...by.entries()]
    .map(([localDate, v]) => ({ localDate, kg: v.reduce((a, b) => a + b, 0) / v.length }))
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
}

/** Pendiente (kg/día) por mínimos cuadrados. */
export function slopePerDay(points: WeighIn[]): number {
  const n = points.length;
  if (n < 2) return 0;
  const xs = points.map((p) => dayIndex(p.localDate));
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = points.reduce((a, p) => a + p.kg, 0) / n;
  let num = 0;
  let den = 0;
  points.forEach((p, i) => {
    num += (xs[i]! - mx) * (p.kg - my);
    den += (xs[i]! - mx) ** 2;
  });
  return den === 0 ? 0 : num / den;
}

/**
 * Estima el mantenimiento con los últimos 28 días que terminan ayer (hoy está incompleto).
 * Devuelve el progreso si aún faltan datos.
 */
export function estimateMaintenance(
  days: IntakeDay[],
  weights: WeighIn[],
  today: string,
): { estimate: MaintenanceEstimate | null; progress: MaintenanceProgress } {
  const end = addDays(today, -1);
  const start = addDays(end, -(WINDOW_DAYS - 1));
  const inWin = (k: string) => k >= start && k <= end;
  const logged = days.filter((d) => d.logged && inWin(d.localDate));
  const weighs = dailyWeights(weights.filter((w) => inWin(w.localDate)));
  const span = weighs.length >= 2 ? dayIndex(weighs[weighs.length - 1]!.localDate) - dayIndex(weighs[0]!.localDate) + 1 : weighs.length;
  const progress: MaintenanceProgress = {
    loggedDays: logged.length,
    weighDays: weighs.length,
    spanDays: span,
    needLogged: MIN_LOGGED_DAYS,
    needWeigh: MIN_WEIGH_DAYS,
    needSpan: MIN_SPAN_DAYS,
  };
  if (logged.length < MIN_LOGGED_DAYS || weighs.length < MIN_WEIGH_DAYS || span < MIN_SPAN_DAYS) {
    return { estimate: null, progress };
  }
  const avgIntake = logged.reduce((a, d) => a + d.kcal, 0) / logged.length;
  const slope = slopePerDay(weighs);
  const tdee = avgIntake - slope * KCAL_PER_KG;
  const meanKg = weighs.reduce((a, w) => a + w.kg, 0) / weighs.length;
  const confidence: Confidence =
    span >= 26 && logged.length >= 21 && weighs.length >= 12 ? 'alta' : span >= 18 && logged.length >= 14 ? 'media' : 'baja';
  return {
    estimate: {
      tdee: round10(tdee),
      avgIntake: Math.round(avgIntake),
      weeklyChangeKg: Math.round(slope * 7 * 100) / 100,
      weeklyChangePct: Math.round(((slope * 7) / meanKg) * 1000) / 10,
      loggedDays: logged.length,
      weighDays: weighs.length,
      spanDays: span,
      confidence,
    },
    progress,
  };
}

/** Déficit máximo: 25 % del mantenimiento (déficits mayores aceleran la pérdida de músculo). */
export const MAX_DEFICIT_FRACTION = 0.25;

/**
 * Meta de kcal para perder `ratePct` % del peso por semana con el mantenimiento real.
 * Helms et al. (2014): 0,5–1 % por semana para conservar masa muscular en definición.
 */
export function suggestedTarget(tdee: number, weightKg: number, ratePct: number): { kcal: number; deficit: number; weeklyKg: number } {
  const weeklyKg = (weightKg * ratePct) / 100;
  const raw = (weeklyKg * KCAL_PER_KG) / 7;
  const deficit = Math.min(raw, tdee * MAX_DEFICIT_FRACTION);
  return { kcal: round10(tdee - deficit), deficit: round10(deficit), weeklyKg: Math.round(((deficit * 7) / KCAL_PER_KG) * 100) / 100 };
}
