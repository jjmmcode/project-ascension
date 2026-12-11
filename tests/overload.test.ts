/**
 * @jest-environment node
 */
import { compareExercise, compareSet, previousFor, type SetLike } from '@/features/training/overload';

const set = (n: number, reps: number | null, kg: number | null, extra: Partial<SetLike> = {}): SetLike => ({
  setNumber: n,
  repetitions: reps,
  weightKg: kg,
  assistanceKg: null,
  durationSeconds: null,
  loadMode: 'external',
  exerciseType: 'reps',
  completed: true,
  ...extra,
});

describe('sobrecarga progresiva por serie', () => {
  it('más peso o más reps cuentan como subida; igual es igual; menos es bajada', () => {
    expect(compareSet(set(1, 10, 20), set(1, 10, 22.5))!.kind).toBe('up');
    expect(compareSet(set(1, 10, 20), set(1, 11, 20))!.kind).toBe('up');
    expect(compareSet(set(1, 12, 20), set(1, 8, 22.5))!.kind).toBe('up'); // inicio de doble progresión
    expect(compareSet(set(1, 10, 20), set(1, 10, 20))!.kind).toBe('same');
    expect(compareSet(set(1, 10, 20), set(1, 9, 20))!.kind).toBe('down');
    expect(compareSet(set(1, 10, 20), set(1, 12, 17.5))!.kind).toBe('down');
    expect(compareSet(undefined, set(1, 10, 20))).toBeNull();
  });

  it('en asistida, menos asistencia es subida; en tiempo se comparan los segundos', () => {
    const a = (assist: number, reps: number) => set(1, reps, null, { loadMode: 'assisted', assistanceKg: assist });
    expect(compareSet(a(30, 8), a(25, 8))!.kind).toBe('up');
    expect(compareSet(a(25, 8), a(30, 10))!.kind).toBe('down');
    const t = (s: number) => set(1, null, null, { exerciseType: 'time', durationSeconds: s, loadMode: 'bodyweight' });
    expect(compareSet(t(40), t(45))!.kind).toBe('up');
    expect(compareSet(t(45), t(45))!.kind).toBe('same');
  });

  it('si la última vez hubo menos series, compara con la última de esa vez', () => {
    const last = [set(1, 10, 20), set(2, 9, 20)];
    expect(previousFor(last, 2)!.repetitions).toBe(9);
    expect(previousFor(last, 4)!.repetitions).toBe(9);
    expect(previousFor([], 1)).toBeUndefined();
  });
});

describe('sobrecarga progresiva por ejercicio', () => {
  it('mejora si alguna serie sube y no bajan más de las que suben; calcula volumen y reps', () => {
    const last = [set(1, 10, 20), set(2, 10, 20), set(3, 9, 20)];
    const r = compareExercise(last, [set(1, 10, 20), set(2, 11, 20), set(3, 10, 20)])!;
    expect(r.improved).toBe(true);
    expect(r.setsUp).toBe(2);
    expect(r.repsDelta).toBe(2);
    expect(r.volumePct).toBeCloseTo((620 - 580) / 580 * 100, 5);
    const worse = compareExercise(last, [set(1, 9, 20), set(2, 9, 20), set(3, 10, 20)])!;
    expect(worse.improved).toBe(false);
    expect(compareExercise([], [set(1, 10, 20)])).toBeNull();
  });
});
