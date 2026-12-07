import type { Migration } from './index';

/** v9 — Orden de los ejercicios dentro de una sesión (arrastrar para reordenar). NULL = orden de creación. */
export const m009SessionOrder: Migration = {
  version: 9,
  name: 'workout_sets_exercise_position',
  statements: [`ALTER TABLE workout_sets ADD COLUMN exercise_position INTEGER`],
};
