import { z } from 'zod';

/** Metas diarias que fijas tú (por defecto, las acordadas en Fitia). */
export const nutritionTargetsSchema = z.object({
  kcal: z.number().int().min(1500, 'Mínimo 1.500 kcal sin supervisión profesional').max(6000, 'Máximo 6.000 kcal'),
  proteinG: z.number().int().min(40).max(400),
  carbsG: z.number().int().min(0).max(800),
  fatG: z.number().int().min(20).max(300),
  /** Ritmo de pérdida buscado, en % del peso por semana (Helms et al., 2014: 0,5–1 %). */
  lossRatePct: z.union([z.literal(0), z.literal(0.25), z.literal(0.5), z.literal(0.75), z.literal(1)]).default(0.5),
});
export type NutritionTargets = z.infer<typeof nutritionTargetsSchema>;
export const NUTRITION_TARGETS_KEY = 'nutrition.targets';
export const DEFAULT_TARGETS: NutritionTargets = { kcal: 2330, proteinG: 200, carbsG: 236, fatG: 65, lossRatePct: 0.5 };

/** Estado de la conexión con Health Connect. */
export const healthConnectStateSchema = z.object({
  connected: z.boolean(),
  lastSyncAt: z.string().nullable().default(null),
});
export type HealthConnectState = z.infer<typeof healthConnectStateSchema>;
export const HEALTH_CONNECT_KEY = 'nutrition.healthConnect';

/** Registro manual de un día (plan B si Health Connect no trae datos). */
export const manualDaySchema = z.object({
  localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kcal: z.number().min(0).max(20000),
  proteinG: z.number().min(0).max(1000),
  carbsG: z.number().min(0).max(2000),
  fatG: z.number().min(0).max(1000),
});
export type ManualDay = z.infer<typeof manualDaySchema>;

/** Días que el usuario confirmó como completos aunque tengan pocas kcal (p. ej. un ayuno real). */
export const confirmedDaysSchema = z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/));
export const CONFIRMED_DAYS_KEY = 'nutrition.confirmedDays';
