/**
 * @jest-environment node
 */
import { alternativesFor, CURATED_ALTERNATIVES } from '@/features/training/alternatives';
import { getLibraryExercise } from '@/features/exercises/library';

describe('alternativas de ejercicio', () => {
  it('el hand grip sugiere primero curl de dedos, sostén del granjero y colgarse de la barra', () => {
    const alt = alternativesFor('ek-9317');
    expect(alt.slice(0, 3).map((a) => a.option.ref.id)).toEqual(['ek-9319', 'ek-9320', 'ek-9322']);
    expect(alt[0]!.reason).toBe('Sustituto recomendado');
  });

  it('la banda de dedos sugiere el curl de muñeca invertido', () => {
    expect(alternativesFor('ek-9318')[0]!.option.ref.id).toBe('ek-9321');
  });

  it('sin lista a mano, completa con el mismo músculo principal y sin repetir ni incluirse', () => {
    const alt = alternativesFor('ek-0042'); // press de banca
    expect(alt.length).toBeGreaterThan(0);
    const ids = alt.map((a) => a.option.ref.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('ek-0042');
    for (const a of alt) {
      expect(getLibraryExercise(a.option.ref.id)!.primary).toContain(getLibraryExercise('ek-0042')!.primary[0]);
    }
  });

  it('todas las alternativas elegidas a mano existen en la biblioteca', () => {
    for (const [from, list] of Object.entries(CURATED_ALTERNATIVES)) {
      expect(getLibraryExercise(from)).not.toBeNull();
      for (const id of list) expect(getLibraryExercise(id)).not.toBeNull();
    }
  });

  it('los nuevos ejercicios de tiempo se miden en segundos', () => {
    expect(getLibraryExercise('ek-9320')!.measure).toBe('time');
    expect(getLibraryExercise('ek-9322')!.measure).toBe('time');
    expect(getLibraryExercise('ek-9322')!.loadMode).toBe('bodyweight');
    expect(getLibraryExercise('ek-9321')!.measure).toBe('reps');
  });
});
