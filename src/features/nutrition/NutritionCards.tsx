import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { AppText, Button, Card, ChoiceChips, TextField } from '@/components/ui';
import { useProfileStore } from '@/stores/profileStore';
import { bodyMetricsRepo } from '@/database';
import { formatNumber, parseDecimal } from '@/lib/numbers';
import { formatShortDate } from '@/lib/time';
import { colors, radius, spacing } from '@/theme';
import { addDays } from './aggregate';
import { KCAL_TOLERANCE, PROTEIN_HIT } from '@/features/attributes/engine';
import type { NutritionTargets } from './schema';
import { logInBody, saveManualDay, setTargets, toggleConfirmedDay, type NutritionDay, type NutritionView } from '@/services/nutrition';

const C = colors.module.nutrition;
const n0 = (x: number) => formatNumber(Math.round(x), 0);
const dayLabel = (key: string, today: string) =>
  key === today ? 'Hoy' : key === addDays(today, -1) ? 'Ayer' : formatShortDate(`${key}T12:00:00Z`).replace(/ \d{4}$/, '');
const proteinOk = (d: NutritionDay, t: NutritionTargets) => d.proteinG >= t.proteinG * PROTEIN_HIT;
const kcalOk = (d: NutritionDay, t: NutritionTargets) => Math.abs(d.kcal - t.kcal) <= t.kcal * KCAL_TOLERANCE;
const num = (s: string) => {
  const v = parseDecimal(s);
  return v == null || Number.isNaN(v) ? null : v;
};

function Bar({ value, target, color }: { value: number; target: number; color: string }) {
  const pct = target > 0 ? Math.min(1, value / target) : 0;
  const over = value > target * (1 + KCAL_TOLERANCE);
  return (
    <View style={styles.barTrack}>
      <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: over ? colors.danger : color }]} />
    </View>
  );
}

function MacroRow({ label, value, target, unit, color }: { label: string; value: number; target: number; unit: string; color: string }) {
  return (
    <View style={styles.macro}>
      <View style={styles.rowBetween}>
        <AppText variant="body">{label}</AppText>
        <AppText variant="body" color={colors.textMuted}>
          {n0(value)} / {n0(target)} {unit}
        </AppText>
      </View>
      <Bar value={value} target={target} color={color} />
    </View>
  );
}

export function TodayCard({ view }: { view: NutritionView }) {
  const d = view.todayDay;
  const t = view.targets;
  return (
    <Card title="Hoy" accent={C}>
      {!d ? (
        <AppText variant="caption">
          Aún no hay comidas de hoy. Registra en Fitia y sincroniza, o usa el registro manual de abajo.
        </AppText>
      ) : (
        <>
          <View style={styles.rowBetween}>
            <AppText variant="numeric">{n0(d.kcal)}</AppText>
            <AppText variant="caption">
              de {n0(t.kcal)} kcal · quedan {n0(Math.max(0, t.kcal - d.kcal))}
            </AppText>
          </View>
          <Bar value={d.kcal} target={t.kcal} color={C} />
          <MacroRow label="Proteína" value={d.proteinG} target={t.proteinG} unit="g" color={colors.success} />
          <MacroRow label="Grasa" value={d.fatG} target={t.fatG} unit="g" color={colors.warning} />
          <MacroRow label="Carbohidratos" value={d.carbsG} target={t.carbsG} unit="g" color={colors.cyan} />
          <AppText variant="caption" color={colors.textFaint}>
            {d.source === 'manual' ? 'Registro manual' : `${d.meals} comida${d.meals === 1 ? '' : 's'} desde Fitia`}
            {d.waterMl ? ` · agua ${formatNumber(d.waterMl / 1000, 1)} L` : ''}
          </AppText>
        </>
      )}
    </Card>
  );
}

export function WeekCard({ view, onChanged }: { view: NutritionView; onChanged?: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const t = view.targets;
  const isPartial = (d: NutritionDay) => view.partialDays.includes(d.localDate);
  const logged = view.week.filter((d) => d.localDate !== view.today && !isPartial(d));
  const hasPartial = view.week.some(isPartial);
  const toggle = async (d: NutritionDay) => {
    if (!profile) return;
    const confirmed = view.confirmedDays.includes(d.localDate);
    if (!isPartial(d) && !confirmed) return;
    Alert.alert(
      confirmed ? 'Volver a marcar como incompleto' : '¿Este día está completo?',
      confirmed
        ? 'El día dejará de contar para el mantenimiento real.'
        : `Tiene solo ${n0(d.kcal)} kcal. Si de verdad comiste eso, confírmalo y contará para el mantenimiento. Si olvidaste anotar comidas, déjalo así: se ignora.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: confirmed ? 'Marcar incompleto' : 'Sí, está completo',
          onPress: async () => {
            await toggleConfirmedDay(db, profile.id, d.localDate);
            onChanged?.();
          },
        },
      ],
    );
  };
  const avg = (f: (d: NutritionDay) => number) => (logged.length ? logged.reduce((a, d) => a + f(d), 0) / logged.length : null);
  const kcal = avg((d) => d.kcal);
  const prot = avg((d) => d.proteinG);
  const fat = avg((d) => d.fatG);
  return (
    <Card title="Últimos 7 días" accent={C}>
      {view.week.length === 0 ? (
        <AppText variant="caption">Sin días registrados todavía.</AppText>
      ) : (
        <>
          <View style={styles.tableHead}>
            <AppText variant="caption" style={styles.colDay}>Día</AppText>
            <AppText variant="caption" style={styles.col}>kcal</AppText>
            <AppText variant="caption" style={styles.col}>Prot.</AppText>
            <AppText variant="caption" style={styles.col}>Grasa</AppText>
          </View>
          {view.week.map((d) => (
            <Pressable key={d.localDate} style={styles.tableRow} onPress={() => toggle(d)} accessibilityRole="button">
              <AppText variant="body" style={styles.colDay} color={isPartial(d) ? colors.textFaint : colors.text}>
                {dayLabel(d.localDate, view.today)}
                {isPartial(d) ? ' ⚠' : view.confirmedDays.includes(d.localDate) ? ' ✓' : ''}
              </AppText>
              <AppText variant="body" style={styles.col} color={isPartial(d) ? colors.textFaint : kcalOk(d, t) ? colors.success : colors.text}>{n0(d.kcal)}</AppText>
              <AppText variant="body" style={styles.col} color={proteinOk(d, t) ? colors.success : colors.text}>{n0(d.proteinG)}</AppText>
              <AppText variant="body" style={styles.col} color={d.fatG > t.fatG * 1.15 ? colors.warning : colors.text}>{n0(d.fatG)}</AppText>
            </Pressable>
          ))}
          {kcal != null ? (
            <AppText variant="caption">
              Media (días cerrados y completos): {n0(kcal)} kcal · {n0(prot!)} g proteína · {n0(fat!)} g grasa
            </AppText>
          ) : null}
          <AppText variant="caption" color={colors.textFaint}>
            Verde: kcal a ±10 % de la meta o proteína al 90 % o más. Naranja: grasa más de 15 % sobre la meta.
          </AppText>
          {hasPartial ? (
            <AppText variant="caption" color={colors.warning}>
              ⚠ Parece registrado a medias (menos del 60 % de la meta): no cuenta para la media ni para el mantenimiento. Tócalo si de verdad
              comiste eso.
            </AppText>
          ) : null}
        </>
      )}
    </Card>
  );
}

const RATES = [
  { value: 0.25, label: '0,25 %' },
  { value: 0.5, label: '0,5 %' },
  { value: 0.75, label: '0,75 %' },
  { value: 1, label: '1 %' },
] as const;

export function MaintenanceCard({ view, onChanged }: { view: NutritionView; onChanged: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const m = view.maintenance;
  const p = view.progress;
  const t = view.targets;
  const setRate = async (r: number) => {
    if (!profile) return;
    await setTargets(db, profile.id, { ...t, lossRatePct: r as NutritionTargets['lossRatePct'] });
    onChanged();
  };
  const apply = async () => {
    if (!profile || !view.suggestion) return;
    await setTargets(db, profile.id, { ...t, kcal: view.suggestion.kcal });
    Alert.alert('Meta actualizada', `Tu meta ahora es ${n0(view.suggestion.kcal)} kcal. Ponla también en Fitia para que ambas coincidan.`);
    onChanged();
  };
  return (
    <Card title="Mantenimiento real" accent={colors.violet}>
      {!m ? (
        <>
          <AppText variant="body">Calculándolo con lo que comes y la tendencia de tu peso.</AppText>
          <AppText variant="caption">
            Días con comida: {p.loggedDays}/{p.needLogged} · días con pesaje: {p.weighDays}/{p.needWeigh} · rango de pesajes: {p.spanDays}/
            {p.needSpan} días (últimas 4 semanas).
          </AppText>
          <AppText variant="caption" color={colors.textFaint}>
            Pésate a diario en ayunas, después del baño. La primera estimación aparece en ~2 semanas y se vuelve fiable a las 4.
          </AppText>
        </>
      ) : m.implausible ? (
        <>
          <AppText variant="heading" color={colors.warning}>Datos inconsistentes</AppText>
          <AppText variant="body">
            El cálculo da {n0(m.tdee)} kcal, menos de lo que gasta tu cuerpo en reposo con algo de movimiento
            {view.bmr != null ? ` (~${n0(view.bmr * 1.2)} kcal)` : ' (mínimo 1.500 kcal)'}. Eso no es posible: suele pasar por días registrados
            a medias o por pocos pesajes con retención de agua.
          </AppText>
          <AppText variant="caption">
            Comes {n0(m.avgIntake)} kcal de media en {m.loggedDays} días completos
            {m.partialDays ? ` (${m.partialDays} descartados por incompletos)` : ''} y {m.weighDays} pesajes. Sigue registrando todo y pésate
            al menos 3 veces por semana; no cambies tu meta por este número.
          </AppText>
        </>
      ) : (
        <>
          <View style={styles.rowBetween}>
            <AppText variant="numeric">{n0(m.tdee)} kcal</AppText>
            <AppText variant="caption" color={m.confidence === 'alta' ? colors.success : m.confidence === 'media' ? colors.warning : colors.textMuted}>
              confianza {m.confidence}
            </AppText>
          </View>
          <AppText variant="caption">
            Comes {n0(m.avgIntake)} kcal de media y tu peso cambia {m.weeklyChangeKg > 0 ? '+' : ''}
            {formatNumber(m.weeklyChangeKg, 2)} kg/semana ({m.weeklyChangePct > 0 ? '+' : ''}
            {formatNumber(m.weeklyChangePct, 1)} %). {m.loggedDays} días completos
            {m.partialDays ? ` (${m.partialDays} descartados por incompletos)` : ''} y {m.weighDays} pesajes.
          </AppText>
          {view.bmr == null ? (
            <AppText variant="caption" color={colors.textFaint}>
              Pon tu año de nacimiento y altura en Ajustes para que la app compare con tu metabolismo basal.
            </AppText>
          ) : null}
          {m.confidence !== 'alta' ? (
            <AppText variant="caption" color={colors.textFaint}>
              Para más confianza: 3 o más pesajes por semana y registrar todas las comidas.
            </AppText>
          ) : null}
          <ChoiceChips label="Ritmo de pérdida (% del peso por semana)" options={RATES} value={t.lossRatePct as 0.25 | 0.5 | 0.75 | 1} onChange={setRate} color={colors.violet} />
          {view.suggestion ? (
            <View style={styles.suggest}>
              <AppText variant="heading">Pon tu meta de Fitia en {n0(view.suggestion.kcal)} kcal</AppText>
              <AppText variant="caption">
                Déficit de {n0(view.suggestion.deficit)} kcal/día ≈ {formatNumber(view.suggestion.weeklyKg, 2)} kg/semana. Tu meta actual:{' '}
                {n0(t.kcal)} kcal.
                {view.suggestion.floored ? ' Limitada al mínimo seguro (1.500 kcal o tu metabolismo basal).' : ''}
              </AppText>
              {Math.abs(view.suggestion.kcal - t.kcal) >= 50 ? (
                <Button label="Usar como mi meta" icon="checkmark" variant="secondary" onPress={apply} />
              ) : (
                <AppText variant="caption" color={colors.success}>Tu meta ya coincide con la sugerencia.</AppText>
              )}
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}

export function WeightCard({ view, onChanged }: { view: NutritionView; onChanged: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const w = view.weight;
  const save = async () => {
    const kg = num(value);
    if (!profile || kg == null || kg < 30 || kg > 300) {
      setError('Introduce un peso entre 30 y 300 kg');
      return;
    }
    await bodyMetricsRepo.create(db, profile.id, { measuredAt: new Date().toISOString(), weightKg: kg, source: 'manual' });
    setValue('');
    setError(null);
    onChanged();
  };
  const delta = w.avg7 != null && w.avgPrev7 != null ? w.avg7 - w.avgPrev7 : null;
  return (
    <Card title="Peso" accent={colors.cyan}>
      <AppText variant="body">
        {w.avg7 != null ? `Media 7 días: ${formatNumber(w.avg7, 1)} kg` : w.latest != null ? `Último: ${formatNumber(w.latest, 1)} kg` : 'Sin pesajes.'}
        {delta != null ? ` (${delta > 0 ? '+' : ''}${formatNumber(delta, 2)} kg vs semana anterior)` : ''}
      </AppText>
      <AppText variant="caption" color={colors.textFaint}>
        Usa la media semanal, no el día suelto: la sal y el agua mueven la balanza 0,5–1 kg. Los pesos que anotes en Fitia también llegan solos.
      </AppText>
      <TextField label="Peso de hoy" unit="kg" value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="Ej. 86,7" error={error} />
      <Button label="Guardar peso" icon="checkmark" variant="secondary" onPress={save} />
    </Card>
  );
}

const signed = (x: number | null, unit: string, d = 1) => (x == null ? '—' : `${x > 0 ? '+' : ''}${formatNumber(x, d)} ${unit}`);

export function InBodyCard({ view, onChanged }: { view: NutritionView; onChanged: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ weight: '', pct: '', smm: '', fat: '' });
  const [error, setError] = useState<string | null>(null);
  const ib = view.inbody;
  const cmp = ib.comparison;
  const save = async () => {
    if (!profile) return;
    try {
      await logInBody(db, profile.id, {
        measuredAt: new Date().toISOString(),
        weightKg: num(f.weight),
        bodyFatPercentage: num(f.pct),
        skeletalMuscleKg: num(f.smm),
        bodyFatKg: num(f.fat),
      });
      setF({ weight: '', pct: '', smm: '', fat: '' });
      setError(null);
      setOpen(false);
      onChanged();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg.includes('[') ? 'Revisa los valores: al menos uno y dentro de rangos razonables.' : msg);
    }
  };
  return (
    <Card title="InBody mensual" accent={colors.success}>
      {ib.latest ? (
        <AppText variant="body">
          {formatShortDate(ib.latest.measuredAt)}: {ib.latest.weightKg != null ? `${formatNumber(ib.latest.weightKg, 1)} kg` : ''}
          {ib.latest.bodyFatPercentage != null ? ` · ${formatNumber(ib.latest.bodyFatPercentage, 1)} % grasa` : ''}
          {ib.latest.skeletalMuscleKg != null ? ` · ${formatNumber(ib.latest.skeletalMuscleKg, 1)} kg músculo` : ''}
        </AppText>
      ) : (
        <AppText variant="caption">Anota aquí tu InBody cada mes para ver si lo que bajas es grasa y no músculo.</AppText>
      )}
      {cmp ? (
        <View style={styles.suggest}>
          <AppText variant="caption">
            vs hace {cmp.days} días · grasa {signed(cmp.fatKg, 'kg')} · músculo {signed(cmp.muscleKg, 'kg')} · peso {signed(cmp.weightKg, 'kg')}
          </AppText>
          <AppText variant="body" color={cmp.verdict === 'good' ? colors.success : cmp.verdict === 'stable' || cmp.verdict === 'incomplete' ? colors.text : colors.warning}>
            {cmp.advice}
          </AppText>
        </View>
      ) : null}
      {open ? (
        <>
          <TextField label="Peso" unit="kg" value={f.weight} onChangeText={(v) => setF({ ...f, weight: v })} keyboardType="decimal-pad" />
          <TextField label="Porcentaje de grasa" unit="%" value={f.pct} onChangeText={(v) => setF({ ...f, pct: v })} keyboardType="decimal-pad" />
          <TextField label="Masa muscular esquelética" unit="kg" value={f.smm} onChangeText={(v) => setF({ ...f, smm: v })} keyboardType="decimal-pad" />
          <TextField label="Masa grasa" unit="kg" optional value={f.fat} onChangeText={(v) => setF({ ...f, fat: v })} keyboardType="decimal-pad" error={error} />
          <AppText variant="caption" color={colors.textFaint}>
            Para comparar mes a mes: misma máquina, por la mañana, en ayunas, después del baño y sin entrenar antes.
          </AppText>
          <Button label="Guardar InBody" icon="checkmark" onPress={save} />
          <Button label="Cancelar" variant="ghost" onPress={() => setOpen(false)} />
        </>
      ) : (
        <Button label="Registrar InBody" icon="body-outline" variant="secondary" onPress={() => setOpen(true)} />
      )}
    </Card>
  );
}

export function TargetsCard({ view, onChanged }: { view: NutritionView; onChanged: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const t = view.targets;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ kcal: '', p: '', c: '', g: '' });
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    setF({ kcal: String(t.kcal), p: String(t.proteinG), c: String(t.carbsG), g: String(t.fatG) });
    setOpen(true);
  };
  const save = async () => {
    if (!profile) return;
    try {
      await setTargets(db, profile.id, {
        kcal: Math.round(num(f.kcal) ?? NaN),
        proteinG: Math.round(num(f.p) ?? NaN),
        carbsG: Math.round(num(f.c) ?? NaN),
        fatG: Math.round(num(f.g) ?? NaN),
        lossRatePct: t.lossRatePct,
      });
      setError(null);
      setOpen(false);
      onChanged();
    } catch {
      setError('Revisa los valores (kcal 1.000–6.000, proteína 40–400 g, grasa 20–300 g).');
    }
  };
  return (
    <Card title="Mis metas" accent={C} action={!open ? <Pressable onPress={start} hitSlop={12}><AppText variant="label" color={colors.cyan}>Editar</AppText></Pressable> : undefined}>
      {!open ? (
        <AppText variant="body">
          {n0(t.kcal)} kcal · {t.proteinG} g proteína · {t.carbsG} g carbohidratos · {t.fatG} g grasa
        </AppText>
      ) : (
        <>
          <TextField label="Calorías" unit="kcal" value={f.kcal} onChangeText={(v) => setF({ ...f, kcal: v })} keyboardType="number-pad" />
          <TextField label="Proteína" unit="g" value={f.p} onChangeText={(v) => setF({ ...f, p: v })} keyboardType="number-pad" />
          <TextField label="Carbohidratos" unit="g" value={f.c} onChangeText={(v) => setF({ ...f, c: v })} keyboardType="number-pad" />
          <TextField label="Grasa" unit="g" value={f.g} onChangeText={(v) => setF({ ...f, g: v })} keyboardType="number-pad" error={error} />
          <AppText variant="caption" color={colors.textFaint}>Usa los mismos valores que en Fitia.</AppText>
          <Button label="Guardar metas" icon="checkmark" onPress={save} />
          <Button label="Cancelar" variant="ghost" onPress={() => setOpen(false)} />
        </>
      )}
    </Card>
  );
}

export function ManualDayCard({ view, onChanged }: { view: NutritionView; onChanged: () => void }) {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const [when, setWhen] = useState<'today' | 'yesterday'>('today');
  const [f, setF] = useState({ kcal: '', p: '', c: '', g: '' });
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!profile) return;
    const kcal = num(f.kcal);
    if (kcal == null) {
      setError('Introduce al menos las kcal');
      return;
    }
    try {
      await saveManualDay(db, profile.id, {
        localDate: when === 'today' ? view.today : addDays(view.today, -1),
        kcal,
        proteinG: num(f.p) ?? 0,
        carbsG: num(f.c) ?? 0,
        fatG: num(f.g) ?? 0,
      });
      setF({ kcal: '', p: '', c: '', g: '' });
      setError(null);
      onChanged();
    } catch {
      setError('Revisa los valores');
    }
  };
  return (
    <Card title="Registro manual (respaldo)">
      <AppText variant="caption">
        Solo si Health Connect no trae un día. Si después Fitia sincroniza ese día, sus datos reemplazan a los manuales.
      </AppText>
      <ChoiceChips label="Día" options={[{ value: 'today', label: 'Hoy' }, { value: 'yesterday', label: 'Ayer' }]} value={when} onChange={setWhen} color={C} />
      <TextField label="Calorías" unit="kcal" value={f.kcal} onChangeText={(v) => setF({ ...f, kcal: v })} keyboardType="number-pad" />
      <TextField label="Proteína" unit="g" value={f.p} onChangeText={(v) => setF({ ...f, p: v })} keyboardType="decimal-pad" />
      <TextField label="Carbohidratos" unit="g" value={f.c} onChangeText={(v) => setF({ ...f, c: v })} keyboardType="decimal-pad" />
      <TextField label="Grasa" unit="g" value={f.g} onChangeText={(v) => setF({ ...f, g: v })} keyboardType="decimal-pad" error={error} />
      <Button label="Guardar día" icon="checkmark" variant="secondary" onPress={save} />
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  barTrack: { height: 8, borderRadius: radius.pill, backgroundColor: colors.bgElevated, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: radius.pill },
  macro: { gap: spacing.xs },
  tableHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: spacing.xs },
  tableRow: { flexDirection: 'row', paddingVertical: spacing.xxs },
  colDay: { flex: 1.3 },
  col: { flex: 1, textAlign: 'right' },
  suggest: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.bgElevated },
});
