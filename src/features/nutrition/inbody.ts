/**
 * Comparación entre dos InBody (lógica pura).
 * La bioimpedancia es fiable para seguir cambios si se mide siempre en el mismo equipo y en las
 * mismas condiciones, pero la hidratación la altera; por eso solo se dan avisos con cambios
 * mayores al ruido habitual (~0,5 kg de músculo, ~1 kg de grasa).
 */
export interface InBodyReading {
  measuredAt: string;
  weightKg: number | null;
  bodyFatPercentage: number | null;
  skeletalMuscleKg: number | null;
  bodyFatKg: number | null;
}

export type InBodyVerdict = 'good' | 'muscle_loss' | 'fat_up' | 'stable' | 'incomplete';

export interface InBodyComparison {
  days: number;
  weightKg: number | null;
  fatKg: number | null;
  fatPct: number | null;
  muscleKg: number | null;
  verdict: InBodyVerdict;
  advice: string;
}

export const MUSCLE_NOISE_KG = 0.5;
export const FAT_NOISE_KG = 1;

const diff = (a: number | null, b: number | null) => (a == null || b == null ? null : Math.round((a - b) * 10) / 10);

/** Masa grasa: la anotada o, si falta, % × peso. */
export const fatMass = (r: InBodyReading): number | null =>
  r.bodyFatKg ?? (r.bodyFatPercentage != null && r.weightKg != null ? (r.bodyFatPercentage * r.weightKg) / 100 : null);

export function compareInBody(prev: InBodyReading, cur: InBodyReading): InBodyComparison {
  const days = Math.round((Date.parse(cur.measuredAt) - Date.parse(prev.measuredAt)) / 86_400_000);
  const fatKg = diff(fatMass(cur), fatMass(prev));
  const muscleKg = diff(cur.skeletalMuscleKg, prev.skeletalMuscleKg);
  const base = { days, weightKg: diff(cur.weightKg, prev.weightKg), fatKg, fatPct: diff(cur.bodyFatPercentage, prev.bodyFatPercentage), muscleKg };
  if (fatKg == null || muscleKg == null) {
    return { ...base, verdict: 'incomplete', advice: 'Anota % de grasa (o masa grasa) y masa muscular en ambos InBody para compararlos.' };
  }
  if (muscleKg <= -MUSCLE_NOISE_KG) {
    return {
      ...base,
      verdict: 'muscle_loss',
      advice: 'Bajó la masa muscular: asegura la proteína diaria y considera un déficit más suave (0,25–0,5 %/semana). Revisa también que la hidratación del día fuera la habitual.',
    };
  }
  if (fatKg >= FAT_NOISE_KG) {
    return { ...base, verdict: 'fat_up', advice: 'Subió la grasa: revisa la adherencia a las kcal de la semana y que tu meta use el mantenimiento real.' };
  }
  if (fatKg <= -FAT_NOISE_KG) {
    return { ...base, verdict: 'good', advice: 'Vas bien: bajas grasa y conservas músculo. Mantén el plan.' };
  }
  return { ...base, verdict: 'stable', advice: 'Sin cambios mayores al margen del equipo. Si buscas definir, confirma que estás en déficit real.' };
}
