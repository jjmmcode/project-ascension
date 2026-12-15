/**
 * @jest-environment node
 */
import { bestSet, byPeriod, isRecord, recordsBySession, sessionWeeksAgo, trendVs, type HistorySession } from '@/features/training/records';
import type { SetLike } from '@/features/training/overload';

const s = (reps: number, kg: number | null, extra: Partial<SetLike> = {}): SetLike => ({
  setNumber: 1, repetitions: reps, weightKg: kg, assistanceKg: null, durationSeconds: null, loadMode: 'external', exerciseType: 'reps', completed: true, ...extra,
});
const h = (id: string, at: string, sets: SetLike[]): HistorySession => ({ workoutId: id, startedAt: at, sets });

describe('récords', () => {
  it('la mejor serie es la de más carga; a igual carga, más reps', () => {
    expect(bestSet([s(12, 20), s(8, 22.5), s(10, 22.5)])!.repetitions).toBe(10);
    expect(bestSet([])).toBeNull();
  });
  it('récord: supera la mejor de siempre; la primera vez no cuenta', () => {
    expect(isRecord(s(10, 20), s(10, 22.5))).toBe(true);
    expect(isRecord(s(10, 20), s(11, 20))).toBe(true);
    expect(isRecord(s(10, 20), s(10, 20))).toBe(false);
    expect(isRecord(null, s(10, 20))).toBe(false);
    const a = (x: number) => s(8, null, { loadMode: 'assisted', assistanceKg: x });
    expect(isRecord(a(30), a(25))).toBe(true);
  });
  it('récords por sesión en orden', () => {
    const hist = [h('a', '2026-11-01T22:00:00Z', [s(10, 20)]), h('b', '2026-11-08T22:00:00Z', [s(10, 22.5)]), h('c', '2026-11-15T22:00:00Z', [s(10, 21)])];
    expect([...recordsBySession(hist).keys()]).toEqual(['b']);
  });
});

describe('tendencia y periodos', () => {
  const hist = [
    h('a', '2026-11-02T22:00:00Z', [s(10, 20), s(10, 20)]),
    h('b', '2026-11-09T22:00:00Z', [s(10, 22.5)]),
    h('c', '2026-12-07T22:00:00Z', [s(10, 25), s(10, 25)]),
  ];
  it('hace 4 semanas: la última sesión de hace ≥ 28 días', () => {
    const now = new Date('2026-12-10T22:00:00Z');
    const past = sessionWeeksAgo(hist, now)!;
    expect(past.workoutId).toBe('b');
    const t = trendVs(past, hist[2]!.sets, now)!;
    expect(t.bestLoadDeltaKg).toBeCloseTo(2.5);
    expect(t.volumePct).toBeCloseTo(((500 - 225) / 225) * 100, 5);
    expect(t.daysAgo).toBe(31);
  });
  it('agrupa por semana (lunes) y por mes', () => {
    const w = byPeriod(hist, 'week');
    expect(w.map((p) => p.key)).toEqual(['2026-11-02', '2026-11-09', '2026-12-07']);
    const m = byPeriod(hist, 'month');
    expect(m.map((p) => [p.key, p.sessions, p.bestLoadKg])).toEqual([['2026-11', 2, 22.5], ['2026-12', 1, 25]]);
  });
});
