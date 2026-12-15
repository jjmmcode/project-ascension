import { useCallback, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppText, Button, Card, ChoiceChips, ReorderModal, Screen, TextField } from '@/components/ui';
import { templatesRepo, type Template } from '@/database/repositories/templates';
import { searchOptions, type ExerciseOption } from '@/features/training/exerciseOptions';
import { alternativesFor } from '@/features/training/alternatives';
import { startPrepared, type PreparedItem } from '@/services/plan';
import { useProfileStore } from '@/stores/profileStore';
import { colors, MIN_TOUCH, radius, spacing } from '@/theme';

let keySeq = 0;

/** Objetivo al cambiar o agregar: se conserva si encaja con el tipo (reps o segundos). */
function targetFor(timed: boolean, base?: string): string {
  if (!base) return timed ? '30 s' : '10–12';
  const isSeconds = /\d\s*(s|seg)/i.test(base);
  if (timed) return isSeconds ? base : '30 s';
  return isSeconds ? '10–12' : base;
}
type Item = PreparedItem & { key: string };

const toItem = (o: ExerciseOption, base?: Pick<Item, 'sets' | 'target' | 'notes' | 'rowId'>): Item => {
  const timed = o.ref.exerciseType === 'time';
  return {
    key: `k${++keySeq}`,
    rowId: base?.rowId ?? null,
    exerciseId: o.ref.id,
    exerciseName: o.ref.name,
    exerciseType: timed ? 'time' : 'reps',
    sets: base?.sets ?? 3,
    target: targetFor(timed, base?.target),
    notes: base?.notes ?? null,
    skip: false,
  };
};

/** Buscador para cambiar o agregar un ejercicio en la preparación. */
function PickerModal({
  visible,
  baseId,
  onPick,
  onClose,
}: {
  visible: boolean;
  baseId: string | null;
  onPick: (o: ExerciseOption) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  const alternatives = useMemo(() => (baseId ? alternativesFor(baseId).map((a) => a.option) : []), [baseId]);
  const results = useMemo(() => searchOptions(query, onlyMine).slice(0, 60), [query, onlyMine]);
  const list = query.trim() ? results : [...alternatives, ...results.filter((r) => !alternatives.includes(r))].slice(0, 60);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modal}>
        <View style={styles.modalHead}>
          <AppText variant="heading">{baseId ? 'Cambiar ejercicio' : 'Agregar ejercicio'}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="Cerrar" onPress={onClose} style={styles.iconBtn}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
        </View>
        <TextField label="Buscar" value={query} onChangeText={setQuery} placeholder="Ej. curl, press inclinado" autoCorrect={false} />
        <View style={styles.switchRow}>
          <AppText variant="caption">Solo con mi equipamiento</AppText>
          <Switch value={onlyMine} onValueChange={setOnlyMine} />
        </View>
        {baseId && !query.trim() ? (
          <AppText variant="label" color={colors.cyan}>
            Alternativas primero
          </AppText>
        ) : null}
        <ScrollView keyboardShouldPersistTaps="handled">
          {list.map((o) => (
            <Pressable
              key={o.ref.id}
              accessibilityRole="button"
              onPress={() => {
                onPick(o);
                setQuery('');
              }}
              style={styles.pickRow}
            >
              <AppText numberOfLines={1}>{o.ref.name}</AppText>
              <AppText variant="caption" numberOfLines={1} color={alternatives.includes(o) ? colors.cyan : colors.textFaint}>
                {alternatives.includes(o) ? `Alternativa · ${o.subtitle}` : o.subtitle}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

export default function PrepareScreen() {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const refresh = useProfileStore((s) => s.refresh);
  const params = useLocalSearchParams<{ templateId?: string }>();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(params.templateId ?? null);
  const [items, setItems] = useState<Item[]>([]);
  const [original, setOriginal] = useState<string>('');
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ key: string | null; baseId: string | null } | null>(null);
  const [reordering, setReordering] = useState(false);

  const loadTemplate = useCallback(
    async (id: string) => {
      const rows = await templatesRepo.exercises(db, id);
      const next: Item[] = rows.map((r) => ({
        key: `k${++keySeq}`,
        rowId: r.id,
        exerciseId: r.exerciseId,
        exerciseName: r.exerciseName,
        exerciseType: r.exerciseType,
        sets: r.sets,
        target: r.target,
        notes: r.notes,
        skip: false,
      }));
      setItems(next);
      setOriginal(JSON.stringify(next.map(({ key: _k, ...rest }) => rest)));
      setError(null);
    },
    [db],
  );

  useFocusEffect(
    useCallback(() => {
      if (!profile) return;
      void templatesRepo.list(db, profile.id).then((list) => {
        const gym = list.filter((t) => t.kind !== 'cardio');
        setTemplates(gym);
        const id = templateId ?? gym[0]?.id ?? null;
        if (id && !items.length) {
          setTemplateId(id);
          void loadTemplate(id);
        }
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, profile]),
  );

  const changed = JSON.stringify(items.map(({ key: _k, ...rest }) => rest)) !== original;
  const active = items.filter((i) => !i.skip);
  const update = (key: string, patch: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const start = async () => {
    if (!profile || !templateId) return;
    if (!active.length) {
      setError('Deja al menos un ejercicio');
      return;
    }
    if (active.some((i) => !i.target.trim() || i.sets < 1)) {
      setError('Cada ejercicio necesita al menos 1 serie y un objetivo (p. ej. 12, 10–12 o 30 s)');
      return;
    }
    setBusy(true);
    try {
      await startPrepared(db, profile.id, templateId, items, save && changed);
      await refresh(db);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace('/workout');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo empezar la sesión');
    } finally {
      setBusy(false);
    }
  };

  const close = (
    <Pressable accessibilityRole="button" accessibilityLabel="Volver" onPress={() => router.back()} style={styles.iconBtn}>
      <Ionicons name="close" size={22} color={colors.text} />
    </Pressable>
  );

  return (
    <Screen title="Preparar sesión" subtitle="Ajusta antes de entrenar" accessory={close}>
      {templates.length > 1 ? (
        <ChoiceChips
          label="Rutina de hoy"
          options={templates.map((t) => ({ value: t.id, label: t.name }))}
          value={templateId ?? ''}
          onChange={(id) => {
            setTemplateId(String(id));
            void loadTemplate(String(id));
          }}
          color={colors.cyan}
        />
      ) : null}
      <Button label={changed ? 'Empezar con estos ajustes' : 'Empezar tal cual'} icon="flash" onPress={start} loading={busy} disabled={!active.length} />
      {error ? (
        <AppText variant="caption" color={colors.danger}>
          {error}
        </AppText>
      ) : null}
      <Card title={`${active.length} ejercicios · ${active.reduce((a, i) => a + i.sets, 0)} series`} accent={colors.primary}>
        {items.map((i) => (
          <View key={i.key} style={[styles.item, i.skip && styles.skipped]}>
            <View style={styles.itemHead}>
              <AppText numberOfLines={2} style={styles.flex} color={i.skip ? colors.textFaint : colors.text}>
                {i.exerciseName}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Cambiar ${i.exerciseName}`}
                onPress={() => setPicker({ key: i.key, baseId: i.exerciseId })}
                style={styles.iconBtn}
                disabled={i.skip}
              >
                <Ionicons name="swap-horizontal" size={22} color={i.skip ? colors.textFaint : colors.cyan} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={i.skip ? `Volver a incluir ${i.exerciseName}` : `Saltar ${i.exerciseName} hoy`}
                onPress={() => update(i.key, { skip: !i.skip })}
                style={styles.iconBtn}
              >
                <Ionicons name={i.skip ? 'eye-off' : 'eye'} size={22} color={i.skip ? colors.warning : colors.textMuted} />
              </Pressable>
            </View>
            {i.skip ? (
              <AppText variant="caption" color={colors.warning}>
                Saltado hoy
              </AppText>
            ) : (
              <View style={styles.controls}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Una serie menos"
                  onPress={() => update(i.key, { sets: Math.max(1, i.sets - 1) })}
                  style={styles.stepBtn}
                >
                  <Ionicons name="remove" size={20} color={colors.text} />
                </Pressable>
                <AppText variant="heading">{i.sets}</AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Una serie más"
                  onPress={() => update(i.key, { sets: Math.min(20, i.sets + 1) })}
                  style={styles.stepBtn}
                >
                  <Ionicons name="add" size={20} color={colors.text} />
                </Pressable>
                <AppText variant="caption">series ×</AppText>
                <TextInput
                  value={i.target}
                  onChangeText={(t) => update(i.key, { target: t })}
                  accessibilityLabel={`Objetivo de ${i.exerciseName}`}
                  style={styles.targetInput}
                  maxLength={24}
                  selectionColor={colors.cyan}
                />
              </View>
            )}
          </View>
        ))}
        <Button label="Agregar ejercicio" icon="add-circle" variant="secondary" onPress={() => setPicker({ key: null, baseId: null })} />
        <Button label="Ordenar (arrastrar)" icon="reorder-three" variant="ghost" onPress={() => setReordering(true)} />
      </Card>
      <Card title="¿Solo hoy o para siempre?" accent={colors.violet}>
        <View style={styles.switchRow}>
          <AppText style={styles.flex}>Guardar también en mi rutina</AppText>
          <Switch value={save} onValueChange={setSave} accessibilityLabel="Guardar también en mi rutina" />
        </View>
        <AppText variant="caption" color={colors.textFaint}>
          {save
            ? 'Los cambios quedan en la rutina: la próxima vez empezará así.'
            : 'Los cambios valen solo para hoy; la próxima vez vuelve tu rutina normal.'}{' '}
          Ajustar el día según cómo llegas (dormiste mal, una máquina ocupada) da resultados similares a seguir el plan fijo.
        </AppText>
      </Card>
      <PickerModal
        visible={!!picker}
        baseId={picker?.baseId ?? null}
        onClose={() => setPicker(null)}
        onPick={(o) => {
          if (picker?.key) {
            setItems((xs) =>
              xs.map((x) => (x.key === picker.key ? { ...toItem(o, x), key: x.key, rowId: x.rowId } : x)),
            );
          } else {
            setItems((xs) => [...xs, toItem(o)]);
          }
          setPicker(null);
        }}
      />
      <ReorderModal
        visible={reordering}
        title="Ordenar la sesión de hoy"
        items={items.map((i) => ({ key: i.key, label: i.exerciseName, sub: i.skip ? 'saltado hoy' : `${i.sets} × ${i.target}` }))}
        onSave={(keys) => {
          setItems((xs) => keys.map((k) => xs.find((x) => x.key === k)!).filter(Boolean));
          setReordering(false);
        }}
        onClose={() => setReordering(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconBtn: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  item: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  skipped: { opacity: 0.55 },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  stepBtn: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  targetInput: {
    minWidth: 96,
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 18,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  modal: { flex: 1, backgroundColor: colors.bg, padding: spacing.md, paddingTop: spacing.xl, gap: spacing.sm },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickRow: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, gap: 2 },
});
