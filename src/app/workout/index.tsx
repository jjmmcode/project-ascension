import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { playSound } from '@/features/sound/sound';
import { barFor, exerciseUsesBar, getBarWeights, getUnits, setBarWeight, setUnit } from '@/services/barbell';
import { platesFromTotal, totalFromPlates } from '@/features/training/barbell';
import { BarPicker } from '@/features/training/BarPicker';
import { fromUnit, suggestionInUnit, toUnit, type WeightUnit } from '@/features/training/units';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { AppText, Button, Card, ReorderModal, EmptyState, RankBadge, Screen, TextField, XPBar } from '@/components/ui';
import { bodyMetricsRepo } from '@/database';
import { effectiveLoadKg, setLoadMode, usableBodyweight, validateAssistance, type LoadMode } from '@/features/training/load';
import { workoutsRepo, type SetTechnique, type Workout, type WorkoutSet } from '@/database/repositories/workouts';
import { findOption } from '@/features/training/exerciseOptions';
import { getLibraryExercise } from '@/features/exercises/library';
import { sessionSuggestions, sessionTargets } from '@/services/plan';
import { workingWeight, type Suggestion } from '@/features/training/progression';
import { adherenceVsLast, goalReps, repDrop, setStatus } from '@/features/training/adherence';
import { compareExercise, compareSet, previousFor, OVERLOAD_XP_CAP, type SetComparison, type ExerciseOverload } from '@/features/training/overload';
import { bestSet, isRecord, RECORD_XP_CAP, sessionWeeksAgo, trendVs, type HistorySession } from '@/features/training/records';
import { RestTimer, restSecondsFor } from '@/features/training/RestTimer';
import { computePhysique } from '@/services/physique';
import { rankUps } from '@/features/physique/physique';
import { LevelUpOverlay, type LevelUpEvent } from '@/components/game/LevelUpOverlay';
import { computeAttributes, ATTRIBUTE_INFO, type AttributePoint } from '@/features/attributes/engine';
import { awardRecoveries, loadAttributeInput } from '@/services/attributes';
import { claimWeakMission, evaluateRank, weakMission, WEAK_MISSION_XP } from '@/services/progression';
import type { Rank } from '@/features/progression/leveling';

const toEventPoint = (p: AttributePoint) => ({ attr: ATTRIBUTE_INFO[p.attr].short, reason: p.reason });
import type { TemplateExercise } from '@/database/repositories/templates';
import { levelFromXp } from '@/features/progression/leveling';
import { abandonWorkout, finishWorkout, MIN_COMPLETED_SETS, recomputeWorkoutEnergy, WorkoutValidationError, type FinishResult } from '@/services/workoutSession';
import { useProfileStore } from '@/stores/profileStore';
import { formatNumber, parseDecimal } from '@/lib/numbers';
import { colors, MIN_TOUCH, radius, spacing } from '@/theme';

function useElapsed(startIso: string | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!startIso) return '00:00';
  const s = Math.max(0, Math.floor((now - new Date(startIso).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

const FIELD_LABEL: Record<LoadMode, string> = { external: 'kg', bodyweight: 'lastre kg', assisted: 'asist. kg' };

interface SetRowProps {
  set: WorkoutSet;
  /** Peso corporal actual (para series nuevas de ejercicios con peso corporal). */
  bodyweightKg: number | null;
  onSaved: () => void;
  onDelete: (set: WorkoutSet) => void;
  /** Se llama al marcar la serie como hecha (inicia el descanso). */
  onCompleted?: (set: WorkoutSet) => void;
  /** Ejercicio con barra: se anotan los discos y se suma este peso. null si no es de barra. */
  barKg?: number | null;
  /** Unidad en que se anota y muestra el peso (se guarda siempre en kg). */
  unit?: WeightUnit;
  /** Misma serie de la última vez que hiciste el ejercicio (sobrecarga progresiva). */
  prev?: WorkoutSet;
  /** Reps objetivo por serie (para marcar «cumplida» o «casi»). */
  goal?: number | null;
  /** Mejor serie de siempre antes de hoy (récord personal). */
  record?: WorkoutSet | null;
}

/** «60 lb × 12», «−10 kg × 8» (asistida) o «45 s». */
function setLabel(s: WorkoutSet, unit: WeightUnit): string {
  if (s.exerciseType === 'time') return `${s.durationSeconds ?? 0} s${s.weightKg ? ` con ${formatNumber(toUnit(s.weightKg, unit)!, 1)} ${unit}` : ''}`;
  if (s.loadMode === 'assisted') return `asist. ${formatNumber(s.assistanceKg ?? 0, 1)} kg × ${s.repetitions ?? 0}`;
  if (!s.weightKg) return `${s.repetitions ?? 0} reps`;
  return `${formatNumber(toUnit(s.weightKg, unit)!, 1)} ${unit} × ${s.repetitions ?? 0}`;
}

/** Texto del indicador de sobrecarga; null si bajó (no se marca en rojo). */
function overloadText(c: SetComparison, set: WorkoutSet, unit: WeightUnit): string | null {
  const reps = (n: number) => `${n > 0 ? '+' : ''}${n} rep${Math.abs(n) === 1 ? '' : 's'}`;
  if (c.kind === 'same') return c.e1rmPct != null ? '= fuerza estimada similar (menos peso, más reps)' : '= igual que la última vez';
  if (c.kind === 'down') return null;
  if (c.loadDeltaKg < -0.05 && c.e1rmPct != null) return `↑ fuerza estimada +${formatNumber(c.e1rmPct, 1)} % (menos peso, más reps)`;
  if (c.loadDeltaKg > 0.05) {
    const amount = formatNumber(set.loadMode === 'assisted' ? c.loadDeltaKg : toUnit(c.loadDeltaKg, unit)!, 2);
    const loadPart = set.loadMode === 'assisted' ? `↑ −${amount} kg de asistencia` : `↑ +${amount} ${unit}`;
    const extra = set.exerciseType === 'time' ? (c.secondsDelta > 0 ? ` · +${c.secondsDelta} s` : '') : c.repsDelta > 0 ? ` · ${reps(c.repsDelta)}` : '';
    return `${loadPart}${extra}`;
  }
  return set.exerciseType === 'time' ? `↑ +${c.secondsDelta} s` : `↑ ${reps(c.repsDelta)}`;
}

function SetRow({ set, bodyweightKg, onSaved, onDelete, onCompleted, barKg = null, unit: unitProp = 'kg', prev, record = null, goal = null }: SetRowProps) {
  const db = useSQLiteContext();
  // Dominadas y fondos: cada serie puede ir con lastre (+) o con asistencia (−).
  const canSwitch = set.loadMode === 'bodyweight';
  const [mode, setMode] = useState<LoadMode>(setLoadMode(set.loadMode, set));
  const bar = mode === 'external' ? barKg : null;
  const unit: WeightUnit = mode === 'external' ? unitProp : 'kg';
  const loadValue = toUnit(mode === 'assisted' ? set.assistanceKg : bar != null ? platesFromTotal(set.weightKg, bar) : set.weightKg, unit);
  const timed = set.exerciseType === 'time';
  const [reps, setReps] = useState((timed ? set.durationSeconds : set.repetitions)?.toString() ?? '');
  const [kg, setKg] = useState(loadValue != null ? formatNumber(loadValue, 2) : '');
  const [error, setError] = useState<string | null>(null);
  const swipe = useRef<SwipeableMethods>(null);

  // Máquina de discos a ambos lados: se anota el total y se muestra cuánto va en cada lado.
  const plates = getLibraryExercise(findOption(set.exerciseId)?.libraryId ?? set.exerciseId)?.plateLoading === 'both-sides';
  const typedKg = parseDecimal(kg);

  // Peso corporal de la serie: el guardado en la serie (foto del día) o el actual.
  const bw = set.bodyweightKg ?? (mode === 'external' ? null : bodyweightKg);

  const save = async (completed: boolean, m: LoadMode = mode) => {
    const r = parseDecimal(reps);
    const w = parseDecimal(kg);
    if ((r !== null && (Number.isNaN(r) || !Number.isInteger(r))) || (w !== null && Number.isNaN(w))) {
      setError('Revisa los números');
      return false;
    }
    if (completed && (r === null || r === 0)) {
      setError(timed ? 'Indica los segundos' : 'Indica las repeticiones');
      return false;
    }
    const assistError = m === 'assisted' ? validateAssistance(w, bw) : null;
    if (assistError) {
      setError(assistError);
      return false;
    }
    try {
      await workoutsRepo.updateSet(db, set.id, {
        repetitions: timed ? null : r,
        durationSeconds: timed ? r : null,
        weightKg: m === 'assisted' ? null : bar != null ? totalFromPlates(fromUnit(w, unit), bar) : fromUnit(w, unit),
        assistanceKg: m === 'assisted' ? w : null,
        bodyweightKg: m === 'external' ? null : bw,
        completed,
      });
      setError(null);
      onSaved();
      return true;
    } catch {
      setError('Valor fuera de rango');
      return false;
    }
  };

  const toggle = async () => {
    const ok = await save(!set.completed);
    if (ok && !set.completed) {
      onCompleted?.(set);
      void playSound('set_done');
    }
    if (ok) void Haptics.impactAsync(set.completed ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
  };

  /** Cambia la serie entre lastre y asistencia, conservando el número escrito. */
  const switchMode = async () => {
    const next: LoadMode = mode === 'assisted' ? 'bodyweight' : 'assisted';
    setMode(next);
    const ok = await save(set.completed, next);
    if (!ok) setMode(mode);
    else void Haptics.selectionAsync();
  };

  const openMenu = () =>
    Alert.alert(`Serie ${set.setNumber}`, '¿Qué quieres hacer con esta serie?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Eliminar serie', style: 'destructive', onPress: () => onDelete(set) },
    ]);

  const typed = parseDecimal(kg);
  const effective =
    mode === 'external'
      ? null
      : effectiveLoadKg(mode, {
          weightKg: mode === 'bodyweight' ? (typed !== null && !Number.isNaN(typed) ? typed : null) : null,
          assistanceKg: mode === 'assisted' ? (typed !== null && !Number.isNaN(typed) ? typed : null) : null,
          bodyweightKg: bw,
        });

  return (
    <ReanimatedSwipeable
      ref={swipe}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Eliminar serie ${set.setNumber}`}
          onPress={() => {
            swipe.current?.close();
            onDelete(set);
          }}
          style={styles.swipeDelete}
        >
          <Ionicons name="trash" size={20} color={colors.text} />
          <AppText variant="label" color={colors.text}>
            Eliminar
          </AppText>
        </Pressable>
      )}
    >
      <View style={styles.setWrap}>
        <View style={[styles.setRow, set.completed && styles.setDone]}>
          <Pressable
            onPress={openMenu}
            accessibilityRole="button"
            accessibilityLabel={`Serie ${set.setNumber}. Abrir opciones`}
            style={styles.setNum}
          >
            <AppText variant="label" color={set.completed ? colors.success : colors.textMuted}>
              {set.setNumber}
            </AppText>
            <Ionicons name="ellipsis-horizontal" size={12} color={colors.textFaint} />
          </Pressable>
          <View style={styles.field}>
            <AppText variant="caption" style={styles.fieldLabel} numberOfLines={1}>
              {timed ? 'seg' : 'reps'}
            </AppText>
            <TextInput
              value={reps}
              onChangeText={setReps}
              onEndEditing={() => void save(set.completed)}
              keyboardType="number-pad"
              placeholder="0"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              accessibilityLabel={`${timed ? 'Segundos' : 'Repeticiones'} serie ${set.setNumber}`}
              selectTextOnFocus
            />
          </View>
          <View style={styles.field}>
            {canSwitch ? (
              <Pressable
                onPress={() => void switchMode()}
                accessibilityRole="button"
                accessibilityLabel={`Serie ${set.setNumber}: ${mode === 'assisted' ? 'asistencia' : 'lastre'}. Toca para cambiar a ${
                  mode === 'assisted' ? 'lastre' : 'asistencia'
                }`}
                hitSlop={8}
                style={[styles.modeChip, mode === 'assisted' && styles.modeChipAssist]}
              >
                <Ionicons name="swap-vertical" size={12} color={mode === 'assisted' ? colors.violet : colors.cyan} />
                <AppText variant="caption" style={[styles.fieldLabel, { color: mode === 'assisted' ? colors.violet : colors.cyan }]} numberOfLines={1}>
                  {FIELD_LABEL[mode]}
                </AppText>
              </Pressable>
            ) : (
              <AppText variant="caption" style={styles.fieldLabel} numberOfLines={1}>
                {bar != null ? `discos ${unit}` : mode === 'external' ? unit : FIELD_LABEL[mode]}
              </AppText>
            )}
            <TextInput
              value={kg}
              onChangeText={setKg}
              onEndEditing={() => void save(set.completed)}
              keyboardType="decimal-pad"
              placeholder={mode === 'external' ? '—' : '0'}
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              accessibilityLabel={`${FIELD_LABEL[mode]} serie ${set.setNumber}`}
              selectTextOnFocus
            />
          </View>
          <Pressable
            onPress={toggle}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: set.completed }}
            accessibilityLabel={`Marcar serie ${set.setNumber} como hecha`}
            style={[styles.check, set.completed && styles.checkOn]}
          >
            <Ionicons name="checkmark" size={22} color={set.completed ? colors.bg : colors.textFaint} />
          </Pressable>
        </View>
        {bar != null ? (
          <AppText variant="caption" color={colors.textFaint} style={styles.effective}>
            {typedKg != null && !Number.isNaN(typedKg)
              ? `${formatNumber(typedKg)} de discos + ${formatNumber(toUnit(bar, unit)!)} de barra = ${formatNumber(toUnit(totalFromPlates(fromUnit(typedKg, unit), bar), unit)!)} ${unit} total${unit === 'lb' ? ` (${formatNumber(totalFromPlates(fromUnit(typedKg, unit), bar)!, 1)} kg)` : ''}`
              : `Anota solo los discos; se suma la barra (${formatNumber(toUnit(bar, unit)!)} ${unit})`}
          </AppText>
        ) : null}
        {bar == null && unit === 'lb' && typedKg != null && !Number.isNaN(typedKg) && typedKg > 0 ? (
          <AppText variant="caption" color={colors.textFaint} style={styles.effective}>
            {formatNumber(typedKg)} lb = {formatNumber(fromUnit(typedKg, 'lb')!, 1)} kg
          </AppText>
        ) : null}
        {plates ? (
          <AppText variant="caption" color={colors.textFaint} style={styles.effective}>
            {typedKg != null && !Number.isNaN(typedKg) && typedKg > 0
              ? `Total de discos ${formatNumber(typedKg)} ${unit} ≈ ${formatNumber(typedKg / 2, 2)} ${unit} por lado`
              : 'Anota el total de discos de ambos lados'}
          </AppText>
        ) : null}
        {mode !== 'external' ? (
          <AppText variant="caption" color={effective != null && effective > 0 ? colors.cyan : colors.textFaint} style={styles.effective}>
            {effective != null
              ? `Carga efectiva ≈ ${formatNumber(effective)} kg (${formatNumber(bw!)} ${mode === 'assisted' ? '−' : '+'} ${formatNumber(
                  typed !== null && !Number.isNaN(typed) ? typed : 0,
                )})`
              : 'Registra tu peso de hoy para calcular la carga efectiva'}
          </AppText>
        ) : null}
        {set.completed && isRecord(record, set) ? (
          <AppText variant="caption" color={colors.warning} style={styles.effective}>
            🏆 Nuevo récord personal (antes: {setLabel(record!, unit)})
          </AppText>
        ) : null}
        {(() => {
          if (!set.completed || timed || set.technique === 'forced') return null;
          const st = setStatus(set.repetitions, goal);
          if (!st) return null;
          const missing = (goal ?? 0) - (set.repetitions ?? 0);
          return (
            <AppText variant="caption" color={st === 'done' ? colors.success : colors.cyan} style={styles.effective}>
              {st === 'done'
                ? `✅ Objetivo cumplido (${set.repetitions}/${goal})${missing < 0 ? ` · +${-missing} extra` : ''}`
                : `🎯 Casi: ${set.repetitions}/${goal}, a ${missing} rep${missing === 1 ? '' : 's'} (esfuerzo efectivo)`}
            </AppText>
          );
        })()}
        {(() => {
          if (!set.completed || set.technique === 'forced') return null;
          const c = compareSet(prev, set);
          const text = c ? overloadText(c, set, unit) : null;
          if (!c || !text) return null;
          return (
            <AppText variant="caption" color={c.kind === 'up' ? colors.success : colors.textFaint} style={styles.effective}>
              {text}
            </AppText>
          );
        })()}
        {set.completed ? <TechniqueChips set={set} onSaved={onSaved} /> : null}
        {error ? (
          <AppText variant="caption" color={colors.danger}>
            {error}
          </AppText>
        ) : null}
      </View>
    </ReanimatedSwipeable>
  );
}

/** Récord de siempre y comparación con hace 4 semanas (con las series de hoy, o la última vez si aún no hay). */
function TrendLine({ history, current, unit }: { history: HistorySession[]; current: WorkoutSet[]; unit: WeightUnit }) {
  const record = bestSet(history.flatMap((h) => h.sets)) as WorkoutSet | null;
  if (!record) return null;
  const done = current.filter((s) => s.completed);
  const todayBest = bestSet(done) as WorkoutSet | null;
  const now = new Date();
  const past = sessionWeeksAgo(history, now, 4);
  const base = done.length ? done : (history[history.length - 1]?.sets ?? []);
  const t = past ? trendVs(past, base, now) : null;
  // A mitad del ejercicio el volumen aún no es comparable
  const finished = !done.length || done.length >= current.length;
  const parts: string[] = [];
  if (t) {
    const loadDelta = t.bestLoadDeltaKg;
    if (Math.abs(loadDelta) > 0.05) {
      const assisted = record.loadMode === 'assisted';
      const v = formatNumber(Math.abs(assisted ? loadDelta : toUnit(loadDelta, unit)!), 1);
      parts.push(assisted ? `${loadDelta > 0 ? '−' : '+'}${v} kg de asistencia` : `${loadDelta > 0 ? '+' : '−'}${v} ${unit} en la mejor serie`);
    } else if (t.bestEffortDelta) {
      parts.push(`${t.bestEffortDelta > 0 ? '+' : ''}${t.bestEffortDelta} ${record.exerciseType === 'time' ? 's' : 'reps'} en la mejor serie`);
    } else parts.push('misma mejor serie');
    if (t.e1rmPct != null && Math.abs(t.e1rmPct) >= 0.5) parts.push(`fuerza estimada ${t.e1rmPct > 0 ? '+' : ''}${formatNumber(t.e1rmPct, 0)} %`);
    if (finished && t.volumePct != null && Math.abs(t.volumePct) >= 0.5) parts.push(`${t.volumePct > 0 ? '+' : ''}${formatNumber(t.volumePct, 0)} % de volumen`);
  }
  const up = t && (t.bestLoadDeltaKg > 0.05 || t.bestEffortDelta > 0 || (t.e1rmPct ?? 0) > 0.5 || (finished && (t.volumePct ?? 0) > 0));
  return (
    <View style={styles.trend}>
      <AppText variant="caption" color={colors.warning}>
        {todayBest && isRecord(record, todayBest)
          ? `🏆 Nuevo récord hoy: ${setLabel(todayBest, unit)} (antes: ${setLabel(record, unit)})`
          : `🏆 Récord: ${setLabel(record, unit)}`}
      </AppText>
      {t ? (
        <AppText variant="caption" color={up ? colors.success : colors.textFaint}>
          📈 {done.length ? 'Hoy' : 'Última vez'} vs hace {Math.round(t.daysAgo / 7)} semanas: {parts.join(' · ')}
        </AppText>
      ) : (
        <AppText variant="caption" color={colors.textFaint}>
          📈 La comparación con hace 4 semanas aparece cuando tengas un mes de historial en este ejercicio.
        </AppText>
      )}
    </View>
  );
}

const TECHNIQUES: { value: SetTechnique; label: string; color: string; hint: string }[] = [
  { value: 'clean', label: '🟢 Limpia', color: colors.success, hint: 'Buena técnica, te quedaban 2+ reps' },
  { value: 'limit', label: '🟡 Al límite', color: colors.warning, hint: 'Técnica bien, te quedaban 0–1 reps' },
  { value: 'forced', label: '🔴 Forzada', color: colors.danger, hint: 'Perdiste técnica: impulso o recorrido incompleto. No cuenta para progresar' },
];

/** Calidad de la serie (opcional, un toque): las forzadas no cuentan para progresar. */
function TechniqueChips({ set, onSaved }: { set: WorkoutSet; onSaved: () => void }) {
  const db = useSQLiteContext();
  const choose = async (t: SetTechnique) => {
    await workoutsRepo.setTechnique(db, set.id, set.technique === t ? null : t);
    onSaved();
  };
  const current = TECHNIQUES.find((t) => t.value === set.technique);
  return (
    <View style={styles.techWrap}>
      <View style={styles.techRow}>
        {TECHNIQUES.map((t) => {
          const on = set.technique === t.value;
          return (
            <Pressable
              key={t.value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${t.label}: ${t.hint}`}
              hitSlop={6}
              onPress={() => void choose(t.value)}
              style={[styles.techChip, { borderColor: on ? t.color : colors.border, backgroundColor: on ? colors.surfaceHigh : 'transparent' }]}
            >
              <AppText variant="caption" color={on ? t.color : colors.textMuted}>
                {t.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {current ? (
        <AppText variant="caption" color={colors.textFaint}>
          {current.hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** % del objetivo de reps de hoy frente a la última vez, y pista de descanso si las reps caen mucho. */
function AdherenceLine({ current, last, goal, plannedSets }: { current: WorkoutSet[]; last: WorkoutSet[]; goal: number | null; plannedSets: number }) {
  const { today, before, finished, diff } = adherenceVsLast(current, last, goal, plannedSets);
  if (!today) return null;
  const drop = finished ? repDrop(current) : null;
  return (
    <View style={styles.trend}>
      <AppText variant="caption" color={diff != null && diff > 0 ? colors.success : colors.cyan}>
        🎯 {finished ? 'Objetivo' : 'Hasta ahora'}: {today.reps}/{today.goalTotal} reps ({today.pct} %)
        {before ? ` · última vez ${finished ? '' : 'en las mismas series '}${before.reps}/${before.goalTotal} (${before.pct} %)` : ''}
        {diff != null && diff !== 0 ? ` · ${diff > 0 ? '+' : ''}${diff} pts` : ''}
      </AppText>
      {drop ? (
        <AppText variant="caption" color={colors.textFaint}>
          ⏱ Tus reps bajaron de {drop.first} a {drop.last}: con 2–3 min de descanso en este ejercicio sostendrías más reps por serie.
        </AppText>
      ) : null}
    </View>
  );
}

/** Resumen de sobrecarga progresiva de un ejercicio frente a la última vez. */
function overloadSummaryText(r: ExerciseOverload): string {
  const parts: string[] = [];
  if (r.volumePct != null && Math.abs(r.volumePct) >= 0.5) parts.push(`${r.volumePct > 0 ? '+' : ''}${formatNumber(r.volumePct, 0)} % de volumen`);
  if (r.repsDelta) parts.push(`${r.repsDelta > 0 ? '+' : ''}${r.repsDelta} reps en total`);
  else if (r.matchedDelta > 0) parts.push(`+${r.matchedDelta} reps en las mismas series`);
  if (r.secondsDelta) parts.push(`${r.secondsDelta > 0 ? '+' : ''}${r.secondsDelta} s en total`);
  parts.push(`${r.setsUp} serie${r.setsUp === 1 ? '' : 's'} mejor${r.setsUp === 1 ? '' : 'es'}`);
  return parts.join(' · ');
}

function OverloadSummary({ result }: { result: ExerciseOverload | null; unitLabel: WeightUnit }) {
  if (!result) return null;
  return (
    <View style={[styles.overload, { borderColor: result.improved ? colors.success : colors.border }]}>
      <AppText variant="label" color={result.improved ? colors.success : colors.textMuted}>
        {result.improved ? '↑ Sobrecarga progresiva lograda' : 'Igual o por debajo de la última vez'}
      </AppText>
      <AppText variant="caption" color={colors.textFaint}>
        {result.improved ? `${overloadSummaryText(result)} · +XP al terminar` : 'Sin problema: lo importante es la tendencia de varias semanas.'}
      </AppText>
    </View>
  );
}

/** Tarjeta para registrar el peso del día cuando hay ejercicios con peso corporal. */
function BodyweightPrompt({ onSaved, reason }: { onSaved: () => void; reason?: string }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const kg = parseDecimal(value);
    if (kg === null || Number.isNaN(kg) || kg < 30 || kg > 300) {
      setError('Introduce un peso entre 30 y 300 kg');
      return;
    }
    if (!profile) return;
    await bodyMetricsRepo.create(db, profile.id, { measuredAt: new Date().toISOString(), weightKg: kg, source: 'manual' });
    setError(null);
    onSaved();
  };
  return (
    <Card title="Tu peso de hoy" accent={colors.cyan}>
      <AppText variant="caption">
        {reason ??
          'Las dominadas y los fondos usan tu peso como carga. Con él, la app calcula la carga efectiva (peso − asistencia o peso + lastre). Se guarda también en Evolution.'}
      </AppText>
      <View style={styles.bwRow}>
        <View style={styles.flex}>
          <TextField label="Peso corporal" unit="kg" value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="Ej. 70" error={error} />
        </View>
      </View>
      <Button label="Guardar peso" icon="checkmark" variant="secondary" onPress={save} />
    </Card>
  );
}

function EnergyCard({ result }: { result: FinishResult }) {
  const db = useSQLiteContext();
  const refreshStore = useProfileStore((s) => s.refresh);
  const [energy, setEnergy] = useState(result.energy);
  if (!energy) {
    return (
      <BodyweightPrompt
        reason="Para estimar las kcal de esta sesión necesito tu peso de los últimos 30 días. Se guarda también en Evolution."
        onSaved={() => {
          void (async () => {
            setEnergy(await recomputeWorkoutEnergy(db, result.workout.id));
            await refreshStore(db);
          })();
        }}
      />
    );
  }
  return (
    <Card title="Gasto estimado" accent={colors.module.nutrition}>
      <AppText variant="display" color={colors.module.nutrition}>
        ≈ {formatNumber(energy.kcal, 0)} kcal
      </AppText>
      <AppText variant="caption">
        Rango probable {formatNumber(energy.low, 0)}–{formatNumber(energy.high, 0)} kcal netas · {energy.minutes} min ·{' '}
        {energy.metLabel} ({formatNumber(energy.met, 1)} MET)
        {result.volumeKg > 0 ? ` · volumen ${formatNumber(result.volumeKg, 0)} kg` : ''}
      </AppText>
      {energy.capped ? (
        <AppText variant="caption" color={colors.warning}>
          La sesión estuvo abierta más tiempo del que corresponde a tus series; usé {energy.minutes} min para no inflar el cálculo.
        </AppText>
      ) : null}
      <View style={styles.fitia}>
        <AppText variant="caption" color={colors.textMuted}>
          Solo de referencia: no lo registres en Fitia. Tu nivel de actividad allí ya incluye tus entrenamientos; si lo sumas,
          Fitia sube tu meta y cuenta el ejercicio dos veces.
        </AppText>
      </View>
      <AppText variant="caption" color={colors.textFaint}>
        Kcal netas: ya descuentan lo que gastarías en reposo, para no contarlo dos veces con tu gasto diario. Estimación del
        Compendio de Actividad Física 2024; sin pulsómetro el margen es de ±20 %. La caminadora se suma aparte.
      </AppText>
    </Card>
  );
}

function ResultView({
  result,
  xpBefore,
  xpAfter,
  muscleUps,
  points,
  recovered,
  rankBefore,
  rankAfter,
  missionXp,
  units,
}: {
  units: Record<string, WeightUnit>;
  rankBefore: Rank;
  rankAfter: Rank;
  missionXp: number;
  result: FinishResult;
  xpBefore: number;
  xpAfter: number;
  muscleUps: LevelUpEvent['muscleUps'];
  points: LevelUpEvent['points'];
  recovered: LevelUpEvent['points'];
}) {
  const after = levelFromXp(Math.max(xpAfter, xpBefore + result.xp.awarded));
  const before = levelFromXp(xpBefore);
  const leveledUp = after.level > before.level;
  const [celebrate, setCelebrate] = useState(
    leveledUp || rankAfter !== rankBefore || muscleUps.length > 0 || recovered.length > 0,
  );
  return (
    <Screen title="Entrenamiento completado" subtitle="Misión cumplida">
      {celebrate ? (
        <LevelUpOverlay
          event={{
            fromLevel: before.level,
            toLevel: after.level,
            fromRank: rankBefore,
            toRank: rankAfter,
            xpGained: xpAfter - xpBefore,
            muscleUps,
            points,
            recovered,
          }}
          onClose={() => setCelebrate(false)}
        />
      ) : null}
      <Card highlighted accent={colors.success}>
        <View style={styles.resultHead}>
          <RankBadge rank={rankAfter} size={56} />
          <View style={styles.flex}>
            <AppText variant="display" color={result.xp.awarded ? colors.cyan : colors.textMuted}>
              {result.xp.awarded ? `+${result.xp.awarded} XP` : '+0 XP'}
            </AppText>
            <AppText variant="caption">
              {result.completedSets} series registradas
              {leveledUp ? ` · ¡Subiste a nivel ${after.level}!` : ''}
            </AppText>
          </View>
        </View>
        <XPBar progress={after.progress} accessibilityLabel={`Nivel ${after.level}`} />
        <AppText variant="caption">
          Nivel {after.level} · {formatNumber(after.xpIntoLevel, 0)} / {formatNumber(after.xpForNext, 0)} XP
        </AppText>
        {result.xp.reason === 'daily_cap' ? (
          <AppText variant="caption" color={colors.warning}>
            Ya recibiste la XP de entrenamiento de hoy. El entrenamiento queda guardado igual: el sistema no premia
            entrenar más de una vez al día.
          </AppText>
        ) : null}
      </Card>
      {result.comebackXp > 0 ? (
        <Card title="Memoria muscular · XP ×2" accent={colors.violet}>
          <AppText variant="caption">
            +{result.comebackXp} XP extra por volver: sigue así hasta recuperar tu nivel máximo.
          </AppText>
        </Card>
      ) : null}
      {result.records.length ? (
        <Card title={`🏆 ${result.records.length === 1 ? 'Récord personal' : `${result.records.length} récords personales`}`} accent={colors.warning}>
          {result.records.map((r) => (
            <AppText key={r.exerciseId} variant="caption" color={colors.warning}>
              {r.exerciseName} · {setLabel(r.best, units[r.exerciseId] ?? 'kg')}
              {r.xp ? ` · +${r.xp} XP` : ''}
            </AppText>
          ))}
          <AppText variant="caption" color={colors.textFaint}>
            Tu mejor serie de siempre en ese ejercicio. Bonus: +15 XP por récord, máximo {RECORD_XP_CAP} al día.
          </AppText>
        </Card>
      ) : null}
      {result.overload.length ? (
        <Card title="Sobrecarga progresiva" accent={colors.success}>
          <AppText variant="heading">
            {result.overload.filter((o) => o.result.improved).length} de {result.overload.length} ejercicios mejoraron
          </AppText>
          {result.overload.map((o) => (
            <AppText key={o.exerciseId} variant="caption" color={o.result.improved ? colors.success : colors.textFaint}>
              {o.result.improved ? '↑' : '='} {o.exerciseName}
              {o.result.improved ? ` · ${overloadSummaryText(o.result)}${o.xp ? ` · +${o.xp} XP` : ''}` : ''}
            </AppText>
          ))}
          <AppText variant="caption" color={colors.textFaint}>
            Comparado con la última vez que hiciste cada ejercicio. Subir peso o subir repeticiones cuentan igual. Bonus: +10 XP por
            ejercicio, máximo {OVERLOAD_XP_CAP} al día.
          </AppText>
        </Card>
      ) : null}
      {missionXp > 0 ? (
        <Card title="Misión semanal completada" accent={colors.module.quests}>
          <AppText variant="caption">Reforzaste tu músculo más débil esta semana: +{missionXp} XP.</AppText>
        </Card>
      ) : null}
      <EnergyCard result={result} />
      <Card title="¿Vas a hacer cardio?" accent={colors.cyan}>
        <AppText variant="caption">
          Registra la caminadora de hoy con lo que marque la máquina: suma a tu Resistencia (RES) y a los minutos de la semana.
        </AppText>
        <Button label="Registrar caminadora" icon="walk" variant="secondary" onPress={() => router.push('/cardio')} />
      </Card>
      <Button label="Volver a Status" icon="pulse" onPress={() => router.replace('/')} />
    </Screen>
  );
}

export default function WorkoutSessionScreen() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const profile = useProfileStore((s) => s.profile);
  const xpNow = useProfileStore((s) => s.totalXp);
  const refreshStore = useProfileStore((s) => s.refresh);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [sets, setSets] = useState<WorkoutSet[]>([]);
  const [targets, setTargets] = useState<Map<string, TemplateExercise>>(new Map());
  const [suggestions, setSuggestions] = useState<Map<string, { suggestion: Suggestion; last: WorkoutSet[] }>>(new Map());
  const [rest, setRest] = useState<{ endsAt: number; total: number; label: string } | null>(null);
  const startRest = useCallback((set: WorkoutSet) => {
    const total = restSecondsFor(set.exerciseId);
    setRest({ endsAt: Date.now() + total * 1000, total, label: `${set.exerciseName} · serie ${set.setNumber} hecha` });
  }, []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    r: FinishResult;
    xpBefore: number;
    xpAfter: number;
    muscleUps: LevelUpEvent['muscleUps'];
    points: LevelUpEvent['points'];
    recovered: LevelUpEvent['points'];
    rankBefore: Rank;
    rankAfter: Rank;
    missionXp: number;
  } | null>(null);
  const [undo, setUndo] = useState<WorkoutSet | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestMetric = useProfileStore((s) => s.latestMetric);
  const bodyweight = usableBodyweight(latestMetric);
  const elapsed = useElapsed(workout?.startedAt);

  const [barWeights, setBarWeights] = useState<Record<string, number>>({});
  const [units, setUnits] = useState<Record<string, WeightUnit>>({});
  const [lastByExercise, setLastByExercise] = useState<Map<string, WorkoutSet[]>>(new Map());
  const [historyByExercise, setHistoryByExercise] = useState<Map<string, HistorySession[]>>(new Map());
  const [barPick, setBarPick] = useState<{ exerciseId: string; name: string } | null>(null);
  const chooseBar = (exerciseId: string, name: string) => setBarPick({ exerciseId, name });
  const load = useCallback(async () => {
    if (!profile) return;
    const w = await workoutsRepo.getInProgress(db, profile.id);
    setWorkout(w);
    setSets(w ? await workoutsRepo.listSets(db, w.id) : []);
    setTargets(w ? await sessionTargets(db, w) : new Map());
    setSuggestions(w ? await sessionSuggestions(db, w) : new Map());
    setBarWeights(await getBarWeights(db, profile.id));
    setUnits(await getUnits(db, profile.id));
    if (w) {
      const list = await workoutsRepo.listSets(db, w.id);
      const ids = [...new Set(list.map((x) => x.exerciseId))];
      const pairs = await Promise.all(
        ids.map(async (id) => [id, await workoutsRepo.exerciseHistory(db, profile.id, id, w.id)] as const),
      );
      setHistoryByExercise(new Map(pairs));
      setLastByExercise(new Map(pairs.map(([id, h]) => [id, h.length ? h[h.length - 1]!.sets : []])));
    } else {
      setHistoryByExercise(new Map());
      setLastByExercise(new Map());
    }
  }, [db, profile]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const groups = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    for (const s of sets) map.set(s.exerciseId, [...(map.get(s.exerciseId) ?? []), s]);
    return [...map.entries()];
  }, [sets]);
  const [reordering, setReordering] = useState(false);
  const reorderItems = useMemo(
    () =>
      groups.map(([id, list]) => ({
        key: id,
        label: list[0]!.exerciseName,
        sub: `${list.filter((x) => x.completed).length}/${list.length} series hechas`,
      })),
    [groups],
  );
  const doneCount = sets.filter((s) => s.completed).length;
  const needsBodyweight = bodyweight == null && sets.some((s) => s.loadMode !== 'external' && s.bodyweightKg == null);

  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);

  if (result) {
    return (
      <ResultView
        result={result.r}
        xpBefore={result.xpBefore}
        xpAfter={result.xpAfter}
        muscleUps={result.muscleUps}
        points={result.points}
        recovered={result.recovered}
        rankBefore={result.rankBefore}
        rankAfter={result.rankAfter}
        missionXp={result.missionXp}
        units={units}
      />
    );
  }

  const close = (
    <Pressable accessibilityRole="button" accessibilityLabel="Minimizar sesión" onPress={() => router.back()} style={styles.iconBtn}>
      <Ionicons name="chevron-down" size={22} color={colors.text} />
    </Pressable>
  );

  if (!workout) {
    return (
      <Screen title="Entrenamiento" subtitle="Sesión" accessory={close}>
        <EmptyState icon="barbell-outline" title="No hay una sesión en curso" message="Empieza una desde Training." />
      </Screen>
    );
  }

  const finish = () =>
    Alert.alert('Terminar entrenamiento', `${doneCount} series hechas. ¿Terminar y guardar?`, [
      { text: 'Seguir entrenando', style: 'cancel' },
      {
        text: 'Terminar',
        onPress: async () => {
          setBusy(true);
          try {
            const xpBefore = xpNow;
            const ranksBefore = profile ? (await computePhysique(db, profile.id)).ranks : [];
            const attrsBefore = profile ? computeAttributes(await loadAttributeInput(db, profile.id)) : null;
            const r = await finishWorkout(db, workout.id);
            const ranksAfter = profile ? (await computePhysique(db, profile.id)).ranks : [];
            let points: LevelUpEvent['points'] = [];
            let recovered: LevelUpEvent['points'] = [];
            if (profile && attrsBefore) {
              const mid = computeAttributes(await loadAttributeInput(db, profile.id));
              recovered = (await awardRecoveries(db, profile.id, attrsBefore, mid)).map(toEventPoint);
              // Con el bonus de memoria muscular puede haber subido otro nivel: recalcular
              const after = computeAttributes(await loadAttributeInput(db, profile.id));
              points = after.points.filter((p) => p.level > attrsBefore.level).map(toEventPoint);
            }
            let rankAfter = useProfileStore.getState().generalRank;
            const rankBefore = rankAfter;
            let missionXp = 0;
            if (profile) {
              const ev = await evaluateRank(db, profile.id);
              rankAfter = ev.passed;
              const m = await weakMission(db, profile.id, new Date(), ev.muscles);
              if (await claimWeakMission(db, profile.id, m)) missionXp = WEAK_MISSION_XP;
            }
            await refreshStore(db);
            const xpAfter = useProfileStore.getState().totalXp;
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            const celebrates = levelFromXp(xpAfter).level > levelFromXp(xpBefore).level || rankAfter !== rankBefore;
            if (!celebrates) {
              void playSound('session_done');
              if (missionXp) setTimeout(() => void playSound('mission'), 700);
            }
            setResult({
              r,
              xpBefore,
              xpAfter,
              muscleUps: rankUps(ranksBefore, ranksAfter),
              points,
              recovered,
              rankBefore,
              rankAfter,
              missionXp,
            });
          } catch (e) {
            Alert.alert('No se puede terminar todavía', e instanceof WorkoutValidationError ? e.message : 'Error al guardar.');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  /** Borra al instante y ofrece «Deshacer» durante 5 s (más rápido que confirmar en pleno entrenamiento). */
  const deleteSet = async (set: WorkoutSet) => {
    await workoutsRepo.deleteSet(db, set.id);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(set);
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
    await load();
  };

  const undoDelete = async () => {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    await workoutsRepo.restoreSet(db, undo);
    setUndo(null);
    await load();
  };

  const removeExercise = (exerciseId: string, name: string, count: number) =>
    Alert.alert(
      'Quitar ejercicio',
      `¿Quitar "${name}" de esta sesión? Se borrarán sus ${count} ${count === 1 ? 'serie' : 'series'}.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Quitar',
          style: 'destructive',
          onPress: async () => {
            await workoutsRepo.removeExercise(db, workout.id, exerciseId);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            await load();
          },
        },
      ],
    );

  const discard = () =>
    Alert.alert('Descartar sesión', 'La sesión se cerrará sin otorgar XP. Las series quedan en el historial como abandonadas.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: async () => {
          await abandonWorkout(db, workout.id);
          await refreshStore(db);
          router.back();
        },
      },
    ]);

  return (
    <View style={styles.flex}>
    <Screen title="Entrenamiento" subtitle={`En curso · ${elapsed}`} accessory={close}>
      <Card highlighted accent={colors.module.training}>
        <View style={styles.summary}>
          <View>
            <AppText variant="numeric">{doneCount}</AppText>
            <AppText variant="caption">series hechas</AppText>
          </View>
          <View>
            <AppText variant="numeric">{groups.length}</AppText>
            <AppText variant="caption">ejercicios</AppText>
          </View>
          <View>
            <AppText variant="numeric">{elapsed}</AppText>
            <AppText variant="caption">duración</AppText>
          </View>
        </View>
        <AppText variant="caption" color={colors.textFaint}>
          Cada serie trae el objetivo de tu rutina y el peso de la última vez. Ajusta lo que hiciste y toca ✓; se guarda al
          instante. Deja 1–3 repeticiones en reserva. Para borrar una serie, deslízala a la
          izquierda o toca su número. La papelera quita el ejercicio completo.
        </AppText>
        {groups.length > 1 ? (
          <Button label="Ordenar ejercicios" icon="reorder-three" variant="secondary" onPress={() => setReordering(true)} />
        ) : null}
      </Card>

      {needsBodyweight ? (
        <BodyweightPrompt
          onSaved={() => {
            void refreshStore(db).then(load);
          }}
        />
      ) : null}

      {groups.map(([exerciseId, list]) => {
        const opt = findOption(exerciseId);
        const target = targets.get(exerciseId);
        return (
          <Card key={exerciseId} title={list[0]!.exerciseName} accent={colors.primary}
            action={
              <View style={styles.cardActions}>
                {opt?.libraryId ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Ver técnica"
                    hitSlop={10}
                    style={styles.cardAction}
                    onPress={() => router.push({ pathname: '/exercises/[id]', params: { id: opt.libraryId! } })}
                  >
                    <Ionicons name="body-outline" size={20} color={colors.violet} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cambiar ${list[0]!.exerciseName} por otro ejercicio`}
                  hitSlop={10}
                  style={styles.cardAction}
                  onPress={() => router.push({ pathname: '/workout/add', params: { swap: exerciseId } })}
                >
                  <Ionicons name="swap-horizontal" size={20} color={colors.cyan} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Quitar ${list[0]!.exerciseName} de la sesión`}
                  hitSlop={10}
                  style={styles.cardAction}
                  onPress={() => removeExercise(exerciseId, list[0]!.exerciseName, list.length)}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.danger} />
                </Pressable>
              </View>
            }
          >
            {target ? (
              <AppText variant="caption" color={colors.cyan}>
                Objetivo: {target.sets} × {target.target}
                {target.exerciseType === 'time' && !/s\b|seg/.test(target.target) ? ' s' : ''}
                {target.notes ? ` · ${target.notes}` : ''}
              </AppText>
            ) : null}
            {list.every((x) => !x.completed) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ver alternativas para ${list[0]!.exerciseName}`}
                hitSlop={8}
                onPress={() => router.push({ pathname: '/workout/add', params: { swap: exerciseId } })}
              >
                <AppText variant="caption" color={colors.violet}>
                  ¿No tienes el equipo o está ocupado? Ver alternativas ›
                </AppText>
              </Pressable>
            ) : null}
            {list[0]!.loadMode === 'external' ? (
              <View style={styles.chipRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Unidad: ${units[exerciseId] ?? 'kg'}. Cambiar a ${(units[exerciseId] ?? 'kg') === 'kg' ? 'libras' : 'kilos'}`}
                  style={styles.barChip}
                  onPress={() => {
                    if (profile) void setUnit(db, profile.id, exerciseId, (units[exerciseId] ?? 'kg') === 'kg' ? 'lb' : 'kg').then(load);
                  }}
                >
                  <Ionicons name="swap-vertical" size={16} color={colors.cyan} />
                  <AppText variant="caption" color={colors.text}>
                    {(units[exerciseId] ?? 'kg') === 'kg' ? 'kg · pasar a lb' : 'lb · pasar a kg'}
                  </AppText>
                </Pressable>
              </View>
            ) : null}
            {exerciseUsesBar(exerciseId) && list[0]!.loadMode === 'external' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cambiar el peso de la barra"
                style={styles.barChip}
                onPress={() => chooseBar(exerciseId, list[0]!.exerciseName)}
              >
                <Ionicons name="barbell-outline" size={16} color={colors.cyan} />
                <AppText variant="caption" color={colors.text}>
                  {barFor(barWeights, exerciseId) ? `Discos + barra de ${formatNumber(barFor(barWeights, exerciseId)!)} kg` : 'Peso total (barra incluida)'} · cambiar
                </AppText>
              </Pressable>
            ) : null}
            {suggestions.get(exerciseId) ? (
              <SuggestionLine
                data={suggestions.get(exerciseId)!}
                working={workingWeight(
                  (historyByExercise.get(exerciseId) ?? []).map((h) => h.sets),
                  goalReps(suggestions.get(exerciseId)?.suggestion, target?.target),
                )}
                barKg={list[0]!.loadMode === 'external' ? barFor(barWeights, exerciseId) : null}
                unit={list[0]!.loadMode === 'external' ? (units[exerciseId] ?? 'kg') : 'kg'}
              />
            ) : null}
            {list.map((s) => (
              <SetRow
                key={`${s.id}-${s.completed}-${s.bodyweightKg ?? bodyweight ?? 'x'}`}
                set={s}
                bodyweightKg={bodyweight}
                barKg={barFor(barWeights, exerciseId)}
                unit={units[exerciseId] ?? 'kg'}
                prev={previousFor(lastByExercise.get(exerciseId) ?? [], s.setNumber) as WorkoutSet | undefined}
                goal={goalReps(suggestions.get(exerciseId)?.suggestion, target?.target)}
                record={
                  // Récord a batir: el de siempre más las series de hoy anteriores a esta (solo se marca la primera que lo supera)
                  bestSet([
                    ...(historyByExercise.get(exerciseId) ?? []).flatMap((h) => h.sets),
                    ...list.filter((x) => x.completed && x.setNumber < s.setNumber),
                  ]) as WorkoutSet | null
                }
                onSaved={() => void load()}
                onCompleted={startRest}
                onDelete={(x) => void deleteSet(x)}
              />
            ))}
            <AdherenceLine
              current={list}
              last={lastByExercise.get(exerciseId) ?? []}
              goal={goalReps(suggestions.get(exerciseId)?.suggestion, target?.target)}
              plannedSets={target?.sets ?? list.length}
            />
            <TrendLine history={historyByExercise.get(exerciseId) ?? []} current={list} unit={units[exerciseId] ?? 'kg'} />
            {list.every((x) => x.completed) ? (
              <OverloadSummary result={compareExercise(lastByExercise.get(exerciseId) ?? [], list)} unitLabel={units[exerciseId] ?? 'kg'} />
            ) : null}
            <Button
              label="Añadir serie"
              icon="add"
              variant="ghost"
              onPress={async () => {
                await workoutsRepo.addSet(db, workout.id, exerciseId);
                await load();
              }}
            />
          </Card>
        );
      })}

      <Button label="Añadir ejercicio" icon="add-circle" variant="secondary" onPress={() => router.push('/workout/add')} />
      <Button label="Añadir cardio (caminadora)" icon="walk" variant="secondary" onPress={() => router.push('/cardio')} />
      <Button
        label={doneCount >= MIN_COMPLETED_SETS ? 'Terminar entrenamiento' : `Terminar (mínimo ${MIN_COMPLETED_SETS} series hechas)`}
        icon="flag"
        onPress={finish}
        loading={busy}
        disabled={doneCount < MIN_COMPLETED_SETS}
      />
      <Button label="Descartar sesión" variant="danger" onPress={discard} />
      {rest ? <View style={{ height: 170 + insets.bottom }} /> : null}
    </Screen>
    <ReorderModal
      visible={reordering}
      title="Ordenar ejercicios"
      items={reorderItems}
      onClose={() => setReordering(false)}
      onSave={(keys) => {
        setReordering(false);
        if (workout) void workoutsRepo.setExerciseOrder(db, workout.id, keys).then(load);
      }}
    />
    <BarPicker
      visible={barPick != null}
      exerciseName={barPick?.name ?? ''}
      current={barPick ? barFor(barWeights, barPick.exerciseId) : null}
      onClose={() => setBarPick(null)}
      onPick={(kg) => {
        const id = barPick?.exerciseId;
        setBarPick(null);
        if (profile && id) void setBarWeight(db, profile.id, id, kg).then(load);
      }}
    />
    {rest && !undo ? (
      <RestTimer
        endsAt={rest.endsAt}
        total={rest.total}
        label={rest.label}
        onAdjust={(d) => setRest((r) => (r ? { ...r, endsAt: Math.max(Date.now(), r.endsAt + d * 1000), total: Math.max(15, r.total + d) } : r))}
        onSkip={() => setRest(null)}
        onDone={() => setTimeout(() => setRest((r) => (r && r.endsAt <= Date.now() ? null : r)), 4000)}
      />
    ) : null}
    {undo ? (
      <View style={[styles.snackbar, { bottom: spacing.xl + insets.bottom }]} accessibilityLiveRegion="polite">
        <AppText variant="body" style={styles.flex}>
          Serie {undo.setNumber} de {undo.exerciseName} eliminada
        </AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Deshacer" onPress={() => void undoDelete()} hitSlop={10}>
          <AppText variant="label" color={colors.cyan}>
            Deshacer
          </AppText>
        </Pressable>
      </View>
    ) : null}
    </View>
  );
}

function SuggestionLine({
  data,
  barKg = null,
  unit = 'kg',
  working = null,
}: {
  data: { suggestion: Suggestion; last: WorkoutSet[] };
  barKg?: number | null;
  unit?: WeightUnit;
  /** Peso de trabajo actual (kg), con técnica. */
  working?: number | null;
}) {
  const s = data.suggestion;
  const u = s.field === 'assistance' ? 'kg' : unit;
  const show = (kg: number) => formatNumber(s.field === 'assistance' ? kg : suggestionInUnit(kg, unit), 2);
  const plates = (kg: number) => (barKg ? `${show(platesFromTotal(kg, barKg)!)} de discos` : '');
  const what = s.field === 'assistance' ? 'asistencia' : 'peso';
  const last = data.last.map((x) => x.repetitions ?? '–').join(', ');
  const workingLine =
    working != null && s.field === 'weight' ? (
      <AppText variant="caption" color={colors.cyan}>
        🏋 Peso de trabajo con buena técnica: {show(working)} {u}
        {barKg ? ` total (${plates(working)})` : ''}
      </AppText>
    ) : null;
  if (s.kind === 'decrease') {
    return (
      <View>
        <AppText variant="caption" color={colors.warning}>
          ↓ Técnica primero: {s.forced} serie{s.forced === 1 ? '' : 's'} forzada{s.forced === 1 ? '' : 's'} la última vez. Baja el {what} {show(s.fromKg)} → {show(s.toKg)} {u}
          {barKg ? ` total (${plates(s.toKg)})` : ''} y busca {s.goalReps} reps controladas. Última vez: {last}.
        </AppText>
        {workingLine}
      </View>
    );
  }
  if (s.kind === 'increase') {
    return (
      <AppText variant="caption" color={colors.success}>
        ↑ Toca subir: {what} {show(s.fromKg)} → {show(s.toKg)} {u}
        {barKg ? ` total (${plates(s.toKg)})` : ''} y empieza en {s.reps} reps (la última vez llegaste al tope en todas con buena técnica: {last}).
      </AppText>
    );
  }
  return (
    <View>
      <AppText variant="caption" color={colors.textMuted}>
        {s.field === 'assistance' ? 'Misma' : 'Mismo'} {what}
        {s.kg != null ? (barKg ? ` (${show(s.kg)} ${u} total, ${plates(s.kg)})` : ` (${show(s.kg)} ${u})`) : ''}: busca {s.goalReps} reps en todas
        las series. Última vez: {last}.
      </AppText>
      {workingLine}
    </View>
  );
}

const styles = StyleSheet.create({
  overload: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, gap: 2 },
  trend: { gap: 2, paddingVertical: spacing.xs },
  flex: { flex: 1 },
  iconBtn: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: { flexDirection: 'row', justifyContent: 'space-between' },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  setDone: { backgroundColor: 'rgba(34,197,94,0.08)' },
  setNum: { width: 36, height: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  setWrap: { backgroundColor: colors.surface, gap: 2 },
  swipeDelete: {
    width: 96,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radius.md,
    marginVertical: spacing.xs,
  },
  effective: { paddingLeft: 44 },
  fitia: {
    gap: 2,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bwRow: { flexDirection: 'row', gap: spacing.sm },
  snackbar: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    bottom: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    elevation: 8,
  },
  field: {
    flex: 1,
    justifyContent: 'center',
    minHeight: MIN_TOUCH + 8,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  input: { color: colors.text, fontSize: 22, fontWeight: '700', paddingVertical: 0, paddingHorizontal: 0 },
  fieldLabel: { fontSize: 11, lineHeight: 14, textTransform: 'uppercase', letterSpacing: 0.5, color: colors.textFaint },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  techWrap: { gap: 2, paddingTop: spacing.xs },
  techRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  techChip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  barChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceHigh,
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(34, 211, 238, 0.4)',
  },
  modeChipAssist: { borderColor: 'rgba(139, 92, 246, 0.5)' },
  check: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: colors.success, borderColor: colors.success },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cardAction: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  resultHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});
