import { adherence, adherenceVsLast, goalReps, repDrop, setStatus } from '@/features/training/adherence';
import { compareExercise, compareSet, e1rm, type SetLike } from '@/features/training/overload';
import { bestE1rm, byPeriod } from '@/features/training/records';

const set = (n: number, reps: number, kg = 50): SetLike => ({
  setNumber: n,
  repetitions: reps,
  weightKg: kg,
  assistanceKg: null,
  durationSeconds: null,
  loadMode: 'external',
  exerciseType: 'reps',
  completed: true,
});
const series = (reps: number[], kg = 50) => reps.map((r, i) => set(i + 1, r, kg));

describe('cumplimiento del objetivo', () => {
  it('marca cumplida, casi (a 1–2 reps) o nada', () => {
    expect(setStatus(12, 12)).toBe('done');
    expect(setStatus(13, 12)).toBe('done');
    expect(setStatus(11, 12)).toBe('near');
    expect(setStatus(10, 12)).toBe('near');
    expect(setStatus(9, 12)).toBeNull();
    expect(setStatus(11, null)).toBeNull();
  });

  it('objetivo: el de la sugerencia o el tope del rango', () => {
    expect(goalReps({ kind: 'reps', kg: 50, goalReps: 12, field: 'weight' }, '10–12')).toBe(12);
    expect(goalReps({ kind: 'increase', fromKg: 50, toKg: 52.5, reps: 10, field: 'weight' }, '10–12')).toBe(10);
    expect(goalReps(null, '8–10')).toBe(10);
    expect(goalReps(null, '30–45 s')).toBeNull();
  });

  it('press de pecho 4×12: 12-9-8-7 (75 %) → 11-11-10-10 (88 %)', () => {
    expect(adherence(series([12, 9, 8, 7]), 12, 4)).toEqual({ reps: 36, goalTotal: 48, pct: 75 });
    expect(adherence(series([11, 11, 10, 10]), 12, 4)).toEqual({ reps: 42, goalTotal: 48, pct: 88 });
    // las reps de más cuentan (el % puede pasar de 100)
    expect(adherence(series([13, 10, 10, 11]), 10, 4)).toEqual({ reps: 44, goalTotal: 40, pct: 110 });
  });

  it('sugiere más descanso si las reps caen 4 o más', () => {
    expect(repDrop(series([12, 9, 8, 7]))).toEqual({ first: 12, last: 7 });
    expect(repDrop(series([11, 11, 10, 10]))).toBeNull();
  });
});

describe('sobrecarga con las mismas series', () => {
  it('11-11-10-10 tras 12-9-8-7 con el mismo peso cuenta como sobrecarga aunque la serie 1 baje', () => {
    const r = compareExercise(series([12, 9, 8, 7]), series([11, 11, 10, 10]))!;
    expect(r.improved).toBe(true);
    expect(r.matchedDelta).toBe(6);
  });
  it('más reps pero con menos peso no cuenta como sobrecarga por reps', () => {
    const r = compareExercise(series([10, 10, 10], 50), [set(1, 9, 50), set(2, 12, 45), set(3, 12, 45)])!;
    expect(r.matchedDelta).toBe(0);
  });
  it('menos reps totales con el mismo peso no es sobrecarga', () => {
    expect(compareExercise(series([12, 10, 10]), series([11, 11, 9]))!.improved).toBe(false);
  });
});

describe('comparación justa a mitad de sesión', () => {
  it('con 1 serie hecha compara solo contra la primera serie de la última vez (no −75 pts)', () => {
    const current = [set(1, 13, 22.7), { ...set(2, 10, 22.7), completed: false }, { ...set(3, 10, 22.7), completed: false }];
    const r = adherenceVsLast(current, series([15, 12, 12, 11], 27.2), 10, 4);
    expect(r.finished).toBe(false);
    expect(r.today).toEqual({ reps: 13, goalTotal: 10, pct: 130 });
    expect(r.before).toEqual({ reps: 15, goalTotal: 10, pct: 150 });
  });
  it('al terminar compara el objetivo completo', () => {
    const r = adherenceVsLast(series([11, 11, 10, 10]), series([12, 9, 8, 7]), 12, 4);
    expect(r.finished).toBe(true);
    expect(r.diff).toBe(13);
  });
});

describe('fuerza estimada al cambiar el peso', () => {
  it('Epley: 60 lb × 15 ≈ 90 lb', () => {
    expect(e1rm(60, 15)).toBeCloseTo(90, 5);
  });
  it('menos peso con muchas más reps cuenta como progreso si la fuerza estimada sube >2 %', () => {
    // 50 kg × 8 (63,3) → 45 kg × 14 (66) = +4,2 %
    const c = compareSet(set(1, 8, 50), set(1, 14, 45))!;
    expect(c.kind).toBe('up');
    expect(c.e1rmPct).toBeCloseTo(4.2, 1);
  });
  it('dentro de ±2 % es igual; si baja más, es bajada (13 × 50 lb tras 15 × 60 lb)', () => {
    expect(compareSet(set(1, 10, 50), set(1, 12, 47.5))!.kind).toBe('same');
    expect(compareSet(set(1, 15, 27.2), set(1, 13, 22.7))!.kind).toBe('down');
  });
  it('el gráfico usa la mayor fuerza estimada del periodo', () => {
    expect(bestE1rm(series([10, 12], 50))).toBeCloseTo(70, 5);
    const pts = byPeriod(
      [
        { workoutId: 'a', startedAt: '2026-12-01T20:00:00.000Z', sets: series([10, 10], 50) },
        { workoutId: 'b', startedAt: '2026-12-08T20:00:00.000Z', sets: series([13, 12], 50) },
      ],
      'week',
    );
    expect(pts.map((p) => Math.round(p.e1rmKg!))).toEqual([67, 72]);
  });
});

describe('calidad de la serie (técnica)', () => {
  const forced = (n: number, reps: number, kg = 40.5): SetLike => ({ ...set(n, reps, kg), technique: 'forced' });

  it('una serie forzada no cuenta como sobrecarga ni para el objetivo', () => {
    const r = compareExercise(series([8, 8, 8], 40.5), [forced(1, 10), forced(2, 10), set(3, 8, 40.5)])!;
    expect(r.improved).toBe(false);
    expect(adherence([forced(1, 10), set(2, 8, 40.5)], 10, 2)!.reps).toBe(8);
  });

  it('las forzadas no son récord ni cuentan en la fuerza estimada', () => {
    expect(bestE1rm([forced(1, 10, 40.5), set(2, 10, 30)])).toBeCloseTo(40, 5);
  });

  it('con la mitad o más de series forzadas sugiere bajar ~10 %', () => {
    const { suggestProgression } = require('@/features/training/progression');
    const s = suggestProgression({
      target: '10–12',
      loadMode: 'external',
      step: 2.5,
      lastSets: [
        { repetitions: 10, weightKg: 40.5, assistanceKg: null, technique: 'forced' },
        { repetitions: 9, weightKg: 40.5, assistanceKg: null, technique: 'forced' },
        { repetitions: 8, weightKg: 40.5, assistanceKg: null, technique: 'limit' },
      ],
    });
    expect(s).toMatchObject({ kind: 'decrease', fromKg: 40.5, toKg: 35.5, forced: 2, goalReps: 12 });
  });

  it('una forzada impide subir de peso aunque llegues al tope', () => {
    const { suggestProgression } = require('@/features/training/progression');
    const s = suggestProgression({
      target: '10–12',
      loadMode: 'external',
      step: 2.5,
      lastSets: [
        { repetitions: 12, weightKg: 30, assistanceKg: null, technique: 'clean' },
        { repetitions: 12, weightKg: 30, assistanceKg: null, technique: 'clean' },
        { repetitions: 12, weightKg: 30, assistanceKg: null, technique: 'forced' },
      ],
    });
    expect(s.kind).toBe('reps');
  });

  it('peso de trabajo: el mayor peso sin técnica perdida con al menos objetivo − 2 reps', () => {
    const { workingWeight } = require('@/features/training/progression');
    expect(
      workingWeight(
        [
          [{ repetitions: 10, weightKg: 40.5, assistanceKg: null, technique: 'forced' }, { repetitions: 11, weightKg: 35, assistanceKg: null, technique: 'clean' }],
          [{ repetitions: 7, weightKg: 37.5, assistanceKg: null, technique: 'limit' }],
        ],
        10,
      ),
    ).toBe(35);
  });
});
