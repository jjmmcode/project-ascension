import type { Migration } from './index';

/** v11 — Si la sesión de caminadora se hizo agarrado de las barras (descuenta ~12 % de kcal). */
export const m011CardioHandrails: Migration = {
  version: 11,
  name: 'cardio_handrails',
  statements: [`ALTER TABLE cardio_sessions ADD COLUMN handrails INTEGER NOT NULL DEFAULT 0`],
};
