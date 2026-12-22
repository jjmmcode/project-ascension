import type { Migration } from './index';

/**
 * v12 — Nutrición (Fase 3).
 * - nutrition_days: totales diarios (kcal y macros). Vienen de Health Connect (lo que escribe
 *   Fitia) o del registro manual. Una fila por día: cada sincronización recalcula el día completo,
 *   así editar o borrar una comida en Fitia nunca duplica datos.
 * - body_metrics.external_id: id del registro en Health Connect, para importar pesos sin duplicar.
 */
export const m012Nutrition: Migration = {
  version: 12,
  name: 'nutrition',
  statements: [
    `CREATE TABLE nutrition_days (
      id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      local_date TEXT NOT NULL,
      kcal REAL NOT NULL CHECK (kcal BETWEEN 0 AND 20000),
      protein_g REAL NOT NULL DEFAULT 0 CHECK (protein_g >= 0),
      carbs_g REAL NOT NULL DEFAULT 0 CHECK (carbs_g >= 0),
      fat_g REAL NOT NULL DEFAULT 0 CHECK (fat_g >= 0),
      fiber_g REAL,
      water_ml REAL,
      meals INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL CHECK (source IN ('health_connect','manual')),
      synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (profile_id, local_date)
    )`,
    `ALTER TABLE body_metrics ADD COLUMN external_id TEXT`,
    `CREATE UNIQUE INDEX ux_body_metrics_external ON body_metrics(profile_id, external_id) WHERE external_id IS NOT NULL`,
  ],
};
