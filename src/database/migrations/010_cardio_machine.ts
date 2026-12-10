import type { Migration } from './index';

/** v10 — Datos que muestra la caminadora (opcionales): frecuencia cardíaca media, distancia y kcal de la máquina. */
export const m010CardioMachine: Migration = {
  version: 10,
  name: 'cardio_machine_data',
  statements: [
    `ALTER TABLE cardio_sessions ADD COLUMN avg_hr INTEGER`,
    `ALTER TABLE cardio_sessions ADD COLUMN machine_km REAL`,
    `ALTER TABLE cardio_sessions ADD COLUMN machine_kcal REAL`,
  ],
};
