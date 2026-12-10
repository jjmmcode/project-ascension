/**
 * @jest-environment node
 */
import { activityEvents, isStreakMilestone, weeklyStreaks, type AttributeInput, type HistoryWorkout } from '@/features/attributes/engine';
import { getLibraryExercise } from '@/features/exercises/library';

// Lunes 2026-11-02, 19:00 en Santiago (22:00Z)
const MON = Date.parse('2026-11-02T22:00:00Z');
const D = 86_400_000;
const at = (dayOffset: number) => new Date(MON + dayOffset * D).toISOString();

function session(dayOffset: number, templateName: string | null = 'Pecho y tríceps', sets = 3): HistoryWorkout {
  const ex = getLibraryExercise('ek-0042')!;
  return {
    id: `w${dayOffset}`,
    startedAt: at(dayOffset),
    templateName,
    sets: Array.from({ length: sets }, () => ({
      libraryId: 'ek-0042', exerciseName: ex.name, primary: ex.primary, performedAt: at(dayOffset),
      completed: true, repetitions: 8, effectiveKg: 60, durationSeconds: null,
    })),
  };
}

const input = (workouts: HistoryWorkout[], cardio: AttributeInput['cardio'] = []): AttributeInput => ({
  xpEvents: [], workouts, gymDays: [1, 2, 4, 5], bodyweightKg: null, now: new Date(MON + 60 * D), cardio,
});
const dis = (i: AttributeInput) => activityEvents(i).filter((e) => e.attr === 'DIS').map((e) => e.kind);

describe('Disciplina por constancia semanal', () => {
  it('la semana se cumple con 4 días cualesquiera (lunes, martes, miércoles y sábado)', () => {
    const k = dis(input([session(0), session(1), session(2, null), session(5)]));
    expect(k.filter((x) => x === 'plan_session')).toHaveLength(4); // también cuenta la sesión libre
    expect(k).toContain('week_almost');
    expect(k).toContain('week_complete');
    expect(k).toContain('weekend');
  });

  it('3 de 4 da el premio menor; dos sesiones el mismo día cuentan como un día', () => {
    const k = dis(input([session(0), session(0.1), session(1), session(3)]));
    expect(k.filter((x) => x === 'plan_session')).toHaveLength(3);
    expect(k).toContain('week_almost');
    expect(k).not.toContain('week_complete');
  });

  it('una sesión con menos de 3 series no cuenta como día', () => {
    expect(dis(input([session(0, 'Pecho', 2)]))).toEqual([]);
  });

  it('cardio de fin de semana da el bonus una vez por semana', () => {
    const k = dis(input([], [
      { at: at(5), minutes: 30, speedKmh: 6, inclinePct: 5 },
      { at: at(6), minutes: 30, speedKmh: 6, inclinePct: 5 },
      { at: at(7 + 5), minutes: 5, speedKmh: 6, inclinePct: 5 }, // < 10 min: no cuenta
    ]));
    expect(k).toEqual(['weekend']);
  });

  it('300 min de cardio en la semana dan un punto extra de RES', () => {
    const ev = activityEvents(input([], [0, 1, 2, 3, 4].map((d) => ({ at: at(d), minutes: 60, speedKmh: 6, inclinePct: 8 }))));
    expect(ev.filter((e) => e.kind === 'cardio_week')).toHaveLength(1);
    expect(ev.filter((e) => e.kind === 'cardio_week_high')).toHaveLength(1);
  });
});

describe('racha semanal con comodín', () => {
  it('fallar una semana no rompe la racha; fallar dos seguidas sí', () => {
    const s = weeklyStreaks(['2026-11-02', '2026-11-09', '2026-11-23', '2026-11-30', '2026-12-21']);
    expect([...s.values()]).toEqual([1, 2, 3, 4, 1]);
  });

  it('hitos: 2 y luego cada 4 semanas', () => {
    expect([1, 2, 3, 4, 5, 8, 12].map(isStreakMilestone)).toEqual([false, true, false, true, false, true, true]);
  });

  it('dos semanas cumplidas seguidas dan el punto de racha', () => {
    const weeks = [0, 7].flatMap((w) => [0, 1, 3, 4].map((d) => session(w + d)));
    const ev = activityEvents(input(weeks)).filter((e) => e.kind === 'streak');
    expect(ev.map((e) => e.reason)).toEqual(['racha de 2 semanas cumplidas']);
  });
});
