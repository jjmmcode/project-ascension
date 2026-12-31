import type { Migration } from './index';

/**
 * v14 — Repara metas de kcal inseguras. La meta sugerida podía bajar de 1.500 kcal cuando el
 * mantenimiento se calculaba con días registrados a medias; si quedó guardada así, vuelve a la
 * meta acordada en Fitia (2.330 kcal).
 */
export const m014SafeKcalTarget: Migration = {
  version: 14,
  name: 'safe_kcal_target',
  statements: [
    `UPDATE settings SET value = json_set(value, '$.kcal', 2330), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE key = 'nutrition.targets' AND json_valid(value) AND CAST(json_extract(value, '$.kcal') AS INTEGER) < 1500`,
  ],
};
