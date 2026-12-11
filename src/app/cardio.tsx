import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppText, Button, Card, ChoiceChips, Screen, TextField } from '@/components/ui';
import { LevelUpOverlay, type LevelUpEvent } from '@/components/game/LevelUpOverlay';
import { useProfileStore } from '@/stores/profileStore';
import { distanceKm, mets, netKcal, outsideValidRange, suggestedMode, type CardioMode } from '@/features/cardio/acsm';
import {
  CARDIO_MIN_MINUTES,
  cardioInputSchema,
  cardioMinutesThisWeek,
  cardioWeight,
  deleteCardio,
  updateCardio,
  listCardio,
  logCardio,
  WEEKLY_CARDIO_MINUTES,
  WEEKLY_CARDIO_MINUTES_HIGH,
  yesterdayOf,
  type CardioSession,
  type LogCardioResult,
} from '@/services/cardio';
import { awardRecoveries, loadAttributeInput } from '@/services/attributes';
import { ATTRIBUTE_INFO, computeAttributes, type AttributePoint } from '@/features/attributes/engine';
import { levelFromXp } from '@/features/progression/leveling';
import { playSound } from '@/features/sound/sound';
import { formatNumber, parseDecimal } from '@/lib/numbers';
import { formatShortDate } from '@/lib/time';
import { colors, MIN_TOUCH, radius, spacing } from '@/theme';

const toEventPoint = (p: AttributePoint) => ({ attr: ATTRIBUTE_INFO[p.attr].short, reason: p.reason });

export default function CardioScreen() {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const refresh = useProfileStore((s) => s.refresh);
  const generalRank = useProfileStore((s) => s.generalRank);
  const [speed, setSpeed] = useState('');
  const [incline, setIncline] = useState('');
  const [minutes, setMinutes] = useState('');
  const [mode, setMode] = useState<CardioMode | null>(null);
  const [when, setWhen] = useState<'today' | 'yesterday'>('today');
  const [hr, setHr] = useState('');
  const [km, setKm] = useState('');
  const [kcalMachine, setKcalMachine] = useState('');
  const [handrails, setHandrails] = useState<'no' | 'yes'>('no');
  const [editing, setEditing] = useState<CardioSession | null>(null);
  const [savedEdit, setSavedEdit] = useState(false);
  const [weight, setWeight] = useState<number | null>(null);
  const [recent, setRecent] = useState<CardioSession[]>([]);
  const [week, setWeek] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LogCardioResult | null>(null);
  const [celebrate, setCelebrate] = useState<LevelUpEvent | null>(null);

  const load = useCallback(async () => {
    if (!profile) return;
    const [w, r, m] = await Promise.all([cardioWeight(db, profile.id), listCardio(db, profile.id, 10), cardioMinutesThisWeek(db, profile.id)]);
    setWeight(w);
    setRecent(r);
    setWeek(m);
  }, [db, profile]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const s = parseDecimal(speed);
  const g = incline.trim() === '' ? 0 : parseDecimal(incline);
  const m = parseDecimal(minutes);
  const effMode: CardioMode = mode ?? (s ? suggestedMode(s) : 'walk');
  const opt = (txt: string) => (txt.trim() === '' ? null : parseDecimal(txt));
  const hrValue = opt(hr);
  const parsed = cardioInputSchema.safeParse({
    mode: effMode,
    speedKmh: s,
    inclinePct: g,
    minutes: m,
    avgHr: hrValue == null ? null : Math.round(hrValue),
    machineKm: opt(km),
    machineKcal: opt(kcalMachine),
    handrails: handrails === 'yes',
  });
  const preview = useMemo(() => {
    if (!parsed.success) return null;
    const v = parsed.data;
    return {
      kcal: weight ? netKcal({ ...v, weightKg: weight }) : null,
      mets: mets(v.mode, v.speedKmh, v.inclinePct),
      km: distanceKm(v.speedKmh, v.minutes),
      outside: outsideValidRange(v.mode, v.speedKmh),
    };
  }, [parsed, weight]);

  const save = async () => {
    if (!profile || !parsed.success) return;
    setBusy(true);
    try {
      const xpBefore = useProfileStore.getState().totalXp;
      const before = computeAttributes(await loadAttributeInput(db, profile.id));
      const r = editing
        ? await updateCardio(db, profile.id, editing.id, parsed.data)
        : await logCardio(db, profile.id, parsed.data, when === 'yesterday' ? yesterdayOf() : new Date());
      const mid = computeAttributes(await loadAttributeInput(db, profile.id));
      const recovered = (await awardRecoveries(db, profile.id, before, mid)).map(toEventPoint);
      const after = computeAttributes(await loadAttributeInput(db, profile.id));
      await refresh(db);
      const xpAfter = useProfileStore.getState().totalXp;
      const from = levelFromXp(xpBefore).level;
      const to = levelFromXp(xpAfter).level;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (to > from || recovered.length) {
        setCelebrate({
          fromLevel: from,
          toLevel: to,
          fromRank: generalRank,
          toRank: generalRank,
          xpGained: xpAfter - xpBefore,
          muscleUps: [],
          points: after.points.filter((p) => p.level > before.level).map(toEventPoint),
          recovered,
        });
      } else void playSound('session_done');
      setSavedEdit(!!editing);
      setResult(r);
      resetForm();
      await load();
    } catch (e) {
      Alert.alert('No se pudo guardar', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    setSpeed('');
    setIncline('');
    setMinutes('');
    setMode(null);
    setHr('');
    setKm('');
    setKcalMachine('');
    setHandrails('no');
    setWhen('today');
    setEditing(null);
  };

  const fmt = (n: number | null) => (n == null ? '' : formatNumber(n, 2).replace(/\./g, ''));
  const startEdit = (c: CardioSession) => {
    setResult(null);
    setEditing(c);
    setSpeed(formatNumber(c.speedKmh, 1));
    setIncline(c.inclinePct ? formatNumber(c.inclinePct, 1) : '');
    setMinutes(formatNumber(c.minutes, 1));
    setMode(c.mode);
    setHr(c.avgHr != null ? String(c.avgHr) : '');
    setKm(fmt(c.machineKm));
    setKcalMachine(c.machineKcal != null ? String(Math.round(c.machineKcal)) : '');
    setHandrails(c.handrails ? 'yes' : 'no');
  };

  const remove = (c: CardioSession) =>
    Alert.alert('Borrar sesión', `${formatShortDate(c.startedAt)} · ${formatNumber(c.minutes)} min. La XP ya ganada se mantiene.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => profile && void deleteCardio(db, profile.id, c.id).then(load),
      },
    ]);

  const close = (
    <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={() => router.back()} style={styles.iconBtn}>
      <Ionicons name="close" size={22} color={colors.text} />
    </Pressable>
  );

  return (
    <Screen title="Caminadora" subtitle="Cardio · resistencia" accessory={close}>
      {celebrate ? <LevelUpOverlay event={celebrate} onClose={() => setCelebrate(null)} /> : null}

      {result ? (
        <Card title={savedEdit ? 'Sesión actualizada' : 'Sesión guardada'} accent={colors.success} highlighted>
          {savedEdit ? (
            <AppText variant="display" color={colors.cyan}>
              {result.session.kcal != null ? `≈ ${result.session.kcal} kcal` : 'Corregida'}
            </AppText>
          ) : (
            <AppText variant="display" color={result.xp.awarded ? colors.cyan : colors.textMuted}>
              +{result.xp.awarded} XP
            </AppText>
          )}
          <AppText variant="caption">
            {savedEdit
              ? `Kcal recalculadas con los datos nuevos${result.xp.awarded ? ` y +${result.xp.awarded} XP que faltaba` : ''}. Los puntos de RES y DIS se rehacen desde el historial.`
              : result.xp.reason === 'daily_cap'
              ? 'Ya recibiste la XP de cardio de hoy; la sesión queda guardada igual.'
              : result.session.minutes < CARDIO_MIN_MINUTES
                ? `Menos de ${CARDIO_MIN_MINUTES} min: se guarda, pero no da XP.`
                : 'Cuenta para tu Resistencia (RES) y el eje Cardio.'}
          </AppText>
          <AppText variant="caption" color={colors.textFaint}>
            Solo de referencia: no lo registres en Fitia. Tu nivel de actividad allí ya incluye el cardio; si lo sumas, Fitia sube tu
            meta y cuenta el ejercicio dos veces.
          </AppText>
        </Card>
      ) : null}

      <Card
        title={editing ? `Editar sesión del ${formatShortDate(editing.startedAt)}` : 'Registrar sesión'}
        accent={editing ? colors.violet : colors.module.hydration}
      >
        <TextField label="Velocidad" unit="km/h" value={speed} onChangeText={setSpeed} keyboardType="decimal-pad" placeholder="Ej. 5,5" />
        <TextField
          label="Inclinación"
          unit="%"
          value={incline}
          onChangeText={setIncline}
          keyboardType="decimal-pad"
          placeholder="0"
          optional
        />
        <TextField label="Duración" unit="min" value={minutes} onChangeText={setMinutes} keyboardType="decimal-pad" placeholder="Ej. 30" />
        <ChoiceChips
          label="Tipo"
          options={[
            { value: 'walk', label: 'Caminar' },
            { value: 'run', label: 'Trotar / correr' },
          ]}
          value={effMode}
          onChange={(v) => setMode(v as CardioMode)}
          color={colors.cyan}
        />
        {editing ? null : (
        <ChoiceChips
          label="Cuándo"
          options={[
            { value: 'today', label: 'Hoy' },
            { value: 'yesterday', label: 'Ayer' },
          ]}
          value={when}
          onChange={(v) => setWhen(v as 'today' | 'yesterday')}
          color={colors.cyan}
        />
        )}
        <ChoiceChips
          label="Barras"
          options={[
            { value: 'no', label: 'Sin agarrarme' },
            { value: 'yes', label: 'Agarrado (derecho)' },
          ]}
          value={handrails}
          onChange={(v) => setHandrails(v as 'no' | 'yes')}
          color={colors.cyan}
        />
        <AppText variant="caption" color={colors.textFaint}>
          Agarrado y derecho se gasta ~12 % menos: la app lo descuenta. No te eches hacia atrás colgado de las barras: ahí se pierde ~32 %.
        </AppText>
        <AppText variant="label" color={colors.textFaint}>
          Lo que marca la máquina (opcional)
        </AppText>
        <TextField label="Frecuencia cardíaca media" unit="lpm" value={hr} onChangeText={setHr} keyboardType="number-pad" placeholder="Ej. 130" optional />
        <TextField label="Distancia" unit="km" value={km} onChangeText={setKm} keyboardType="decimal-pad" placeholder="Ej. 3,5" optional />
        <TextField
          label="Calorías"
          unit="kcal"
          value={kcalMachine}
          onChangeText={setKcalMachine}
          keyboardType="number-pad"
          placeholder="Ej. 350"
          optional
        />
        {preview ? (
          <View style={styles.preview}>
            <AppText variant="heading">
              {preview.kcal != null ? `≈ ${formatNumber(preview.kcal, 0)} kcal` : 'kcal: registra tu peso'} · {formatNumber(preview.km, 2)} km ·{' '}
              {formatNumber(preview.mets, 1)} MET
            </AppText>
            {preview.outside ? (
              <AppText variant="caption" color={colors.warning}>
                {effMode === 'walk'
                  ? 'La fórmula de caminar es más precisa entre 3 y 6 km/h; si a esta velocidad trotas, elige «Trotar / correr».'
                  : 'La fórmula de correr es más precisa desde 8 km/h (o desde 4,8 km/h si de verdad trotas).'}
              </AppText>
            ) : null}
          </View>
        ) : (
          <AppText variant="caption" color={colors.textFaint}>
            Velocidad entre 1 y 25 km/h, inclinación de 0 a 30 % y hasta 300 min. Frecuencia cardíaca entre 40 y 220 lpm.
          </AppText>
        )}
        <Button
          label={editing ? 'Guardar cambios' : 'Guardar sesión'}
          icon={editing ? 'checkmark-circle' : 'walk'}
          onPress={save}
          loading={busy}
          disabled={!parsed.success}
        />
        {editing ? <Button label="Cancelar edición" icon="close-circle" variant="secondary" onPress={resetForm} /> : null}
        <AppText variant="caption" color={colors.textFaint}>
          Kcal netas (sin el gasto en reposo) con las ecuaciones del ACSM y tu último peso
          {weight ? ` (${formatNumber(weight)} kg)` : ''}. Si marcas «Agarrado», se descuenta ~12 % (estudio de Cybex y UMass Lowell,
          2014). Las kcal de la máquina se guardan como referencia: suelen salir más altas que las reales (en mediciones con
          analizador de oxígeno, alrededor de un 20 %), por eso la app muestra su propio cálculo.
        </AppText>
      </Card>

      <Card title="Esta semana (lunes a domingo)" accent={colors.cyan}>
        <AppText variant="heading">
          {formatNumber(week, 0)} / {week >= WEEKLY_CARDIO_MINUTES ? WEEKLY_CARDIO_MINUTES_HIGH : WEEKLY_CARDIO_MINUTES} min
        </AppText>
        <AppText variant="caption">
          La OMS recomienda entre 150 y 300 min por semana de actividad moderada. Llegar a 150 da un punto de RES, llegar a 300 da otro,
          y cada sesión de 20 min o más también suma. El cardio del sábado o el domingo cuenta además como fin de semana activo (DIS).
        </AppText>
      </Card>

      {recent.length ? (
        <Card title="Historial">
          {recent.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => startEdit(c)}
              onLongPress={() => remove(c)}
              accessibilityHint="Toca para editar; mantén presionado para borrar"
              style={[styles.row, editing?.id === c.id && { opacity: 0.6 }]}
            >
              <View style={styles.flex}>
                <AppText variant="body">
                  {formatShortDate(c.startedAt)} · {formatNumber(c.minutes)} min · {formatNumber(c.speedKmh)} km/h ·{' '}
                  {formatNumber(c.inclinePct)} %
                </AppText>
                <AppText variant="caption" color={colors.textFaint}>
                  {c.mode === 'walk' ? 'Caminata' : 'Carrera'}
                  {c.kcal != null ? ` · ${c.kcal} kcal` : ''}
                  {c.handrails ? ' · con barras' : ''}
                  {c.avgHr != null ? ` · ${c.avgHr} lpm` : ''}
                  {c.machineKm != null ? ` · ${formatNumber(c.machineKm, 2)} km` : ''}
                  {c.machineKcal != null ? ` · máquina ${formatNumber(c.machineKcal, 0)} kcal` : ''}
                </AppText>
              </View>
            </Pressable>
          ))}
          <AppText variant="caption" color={colors.textFaint}>
            Toca una sesión para editarla (las kcal se recalculan y los puntos de RES y DIS se rehacen solos). Mantén presionada para borrarla.
          </AppText>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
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
  preview: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: MIN_TOUCH },
  flex: { flex: 1, gap: 2 },
});
