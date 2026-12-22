/**
 * Agregación por día de los registros de Health Connect (lógica pura).
 * Fitia escribe un NutritionRecord por comida; aquí se suman por día local.
 */
import { localDateKey } from '@/lib/time';

export interface HcNutrition {
  id: string;
  startTime: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  origin: string;
}
export interface HcWater {
  id: string;
  startTime: string;
  ml: number;
}
export interface HcWeight {
  id: string;
  time: string;
  kg: number;
  origin: string;
}

export interface DayTotals {
  localDate: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  waterMl: number;
  meals: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function aggregateDays(nutrition: HcNutrition[], water: HcWater[] = []): Map<string, DayTotals> {
  const out = new Map<string, DayTotals>();
  const get = (key: string) => {
    let d = out.get(key);
    if (!d) {
      d = { localDate: key, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, waterMl: 0, meals: 0 };
      out.set(key, d);
    }
    return d;
  };
  const seen = new Set<string>();
  for (const n of nutrition) {
    if (seen.has(n.id)) continue; // páginas repetidas
    seen.add(n.id);
    const d = get(localDateKey(new Date(n.startTime)));
    d.kcal += n.kcal;
    d.proteinG += n.proteinG;
    d.carbsG += n.carbsG;
    d.fatG += n.fatG;
    d.fiberG += n.fiberG;
    d.meals += 1;
  }
  for (const w of water) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    get(localDateKey(new Date(w.startTime))).waterMl += w.ml;
  }
  for (const d of out.values()) {
    d.kcal = Math.round(d.kcal);
    d.proteinG = r1(d.proteinG);
    d.carbsG = r1(d.carbsG);
    d.fatG = r1(d.fatG);
    d.fiberG = r1(d.fiberG);
    d.waterMl = Math.round(d.waterMl);
  }
  return out;
}

/** Días locales consecutivos entre dos claves YYYY-MM-DD (ambas incluidas). */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  while (d.getTime() <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export const addDays = (key: string, n: number): string => {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
