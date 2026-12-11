import { getLibraryExercise, LIBRARY, MUSCLE_GROUP_LABEL } from '@/features/exercises/library';
import { findOption, PICKABLE_OPTIONS, type ExerciseOption } from '@/features/training/exerciseOptions';

/**
 * Sustitutos elegidos a mano para casos frecuentes (equipo que se olvida o una máquina ocupada).
 * Van primero y en este orden; el resto se completa con ejercicios del mismo músculo principal.
 * Base: cambiar un ejercicio por otro que entrena el mismo músculo con un estímulo parecido da
 * adaptaciones similares (revisión sistemática de Kassiano et al., 2022).
 */
export const CURATED_ALTERNATIVES: Record<string, string[]> = {
  // Hand grip → agarre de aplastamiento y de sostén con mancuerna o barra
  'ek-9317': ['ek-9319', 'ek-9320', 'ek-9322'],
  // Banda de extensión de dedos → extensores del antebrazo
  'ek-9318': ['ek-9321', 'ek-9327', 'ek-0257'],
  // Curl de muñeca ↔ curl de dedos
  'ek-9306': ['ek-9326', 'ek-9327', 'ek-9319', 'ek-9320'],
  'ek-9326': ['ek-9327', 'ek-9306', 'ek-9319'],
  'ek-9327': ['ek-9326', 'ek-9306', 'ek-9321'],
  'ek-9319': ['ek-9306', 'ek-9317'],
  'ek-9321': ['ek-9327', 'ek-9318', 'ek-0257'],
  'ek-9320': ['ek-9322', 'ek-9317'],
  'ek-9322': ['ek-9320', 'ek-9317'],
  // Elevaciones posteriores: polea ↔ mancuernas
  'ek-0035': ['ek-9325', 'ek-0032', 'ek-0023'],
  'ek-9325': ['ek-0035', 'ek-0032', 'ek-0023'],
  // Gemelos: prensa de gemelos ↔ gemelos de pie / sentado en máquina
  'ek-9328': ['ek-0282', 'ek-0279'],
  'ek-0282': ['ek-9328', 'ek-0279'],
};

export interface Alternative {
  option: ExerciseOption;
  reason: string;
}

const libraryIdOf = (exerciseId: string) => findOption(exerciseId)?.libraryId ?? exerciseId;

/**
 * Hasta `limit` alternativas para un ejercicio de la sesión: primero las elegidas a mano, luego las
 * que comparten el músculo principal, priorizando las que encajan con tu equipamiento, el mismo
 * tipo de medida (reps o tiempo) y los mismos músculos principales.
 */
export function alternativesFor(exerciseId: string, limit = 6): Alternative[] {
  const libId = libraryIdOf(exerciseId);
  const base = getLibraryExercise(libId);
  const out: Alternative[] = [];
  const seen = new Set([exerciseId, libId]);

  for (const id of CURATED_ALTERNATIVES[libId] ?? []) {
    const option = PICKABLE_OPTIONS.find((o) => o.ref.id === id);
    if (!option || seen.has(id)) continue;
    seen.add(id);
    out.push({ option, reason: 'Sustituto recomendado' });
  }
  if (!base) return out.slice(0, limit);

  const main = base.primary[0];
  const scored = LIBRARY.filter((e) => !seen.has(e.id) && main && e.primary.includes(main))
    .map((e) => {
      const sharedPrimary = e.primary.filter((m) => base.primary.includes(m)).length;
      const score =
        (e.fitsMyEquipment ? 4 : 0) +
        (e.measure === base.measure ? 2 : 0) +
        (e.primary[0] === main ? 2 : 0) +
        sharedPrimary;
      return { e, score };
    })
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name, 'es'));

  for (const { e } of scored) {
    if (out.length >= limit) break;
    const option = PICKABLE_OPTIONS.find((o) => o.ref.id === e.id);
    if (!option) continue;
    out.push({ option, reason: `Mismo músculo: ${MUSCLE_GROUP_LABEL[main!]}` });
  }
  return out.slice(0, limit);
}
