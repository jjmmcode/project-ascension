import type { Migration } from './index';

/**
 * v13 — Calidad de la serie: clean (limpia, quedaban 2+ reps), limit (al límite, 0–1 reps),
 * forced (forzada: se perdió la técnica). Las forzadas no cuentan para progresar.
 */
export const m013SetTechnique: Migration = {
  version: 13,
  name: 'set_technique',
  statements: [
    `ALTER TABLE workout_sets ADD COLUMN technique TEXT CHECK (technique IS NULL OR technique IN ('clean','limit','forced'))`,
  ],
};
