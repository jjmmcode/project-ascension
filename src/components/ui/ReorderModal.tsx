import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AppText } from './AppText';
import { Button } from './Button';
import { colors, MIN_TOUCH, radius, spacing } from '@/theme';

export interface ReorderItem {
  key: string;
  label: string;
  sub?: string;
}

const ROW_H = 64;
const GAP = 8;
const STEP = ROW_H + GAP;

/** Mueve un elemento de `from` a `to` (pura, exportada para pruebas). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it!);
  return out;
}

/**
 * Lista para reordenar arrastrando desde el asa (≡) o con las flechas.
 * Va dentro de su propio GestureHandlerRootView porque en Android el Modal no hereda el de la app.
 */
export function ReorderModal({
  visible,
  title,
  items,
  onSave,
  onClose,
}: {
  visible: boolean;
  title: string;
  items: ReorderItem[];
  onSave: (keys: string[]) => void;
  onClose: () => void;
}) {
  const [order, setOrder] = useState(items);
  const [drag, setDrag] = useState<{ key: string; dy: number } | null>(null);
  const consumed = useRef(0);

  useEffect(() => {
    if (visible) setOrder(items);
  }, [visible, items]);

  const move = (key: string, delta: number) => {
    setOrder((cur) => {
      const i = cur.findIndex((x) => x.key === key);
      const to = Math.max(0, Math.min(cur.length - 1, i + delta));
      return i === to ? cur : moveItem(cur, i, to);
    });
  };

  const panFor = (key: string) =>
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetY([-6, 6])
      .onStart(() => {
        consumed.current = 0;
        setDrag({ key, dy: 0 });
        void Haptics.selectionAsync();
      })
      .onUpdate((e) => {
        const rest = e.translationY - consumed.current;
        const steps = Math.trunc(rest / STEP + (rest > 0 ? 0.5 : -0.5));
        if (steps !== 0) {
          let applied = 0;
          setOrder((cur) => {
            const i = cur.findIndex((x) => x.key === key);
            const to = Math.max(0, Math.min(cur.length - 1, i + steps));
            applied = to - i;
            return applied === 0 ? cur : moveItem(cur, i, to);
          });
          consumed.current += applied * STEP;
          if (applied !== 0) void Haptics.selectionAsync();
        }
        setDrag({ key, dy: e.translationY - consumed.current });
      })
      .onFinalize(() => setDrag(null));

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.flex}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <AppText variant="title">{title}</AppText>
            <AppText variant="caption" color={colors.textFaint}>
              Mantén y arrastra desde ≡, o usa las flechas.
            </AppText>
            <View style={{ gap: GAP }}>
              {order.map((it, i) => {
                const active = drag?.key === it.key;
                return (
                  <View
                    key={it.key}
                    style={[
                      styles.row,
                      active && styles.rowActive,
                      active && { transform: [{ translateY: drag!.dy }], zIndex: 10 },
                    ]}
                  >
                    <GestureDetector gesture={panFor(it.key)}>
                      <View style={styles.handle} accessibilityLabel={`Arrastrar ${it.label}`}>
                        <Ionicons name="reorder-three" size={26} color={active ? colors.cyan : colors.textMuted} />
                      </View>
                    </GestureDetector>
                    <View style={styles.flex}>
                      <AppText variant="body" numberOfLines={1}>
                        {i + 1}. {it.label}
                      </AppText>
                      {it.sub ? (
                        <AppText variant="caption" color={colors.textFaint} numberOfLines={1}>
                          {it.sub}
                        </AppText>
                      ) : null}
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Subir ${it.label}`} disabled={i === 0} onPress={() => move(it.key, -1)} hitSlop={6}>
                      <Ionicons name="chevron-up" size={20} color={i === 0 ? colors.surfaceHigh : colors.textMuted} />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Bajar ${it.label}`}
                      disabled={i === order.length - 1}
                      onPress={() => move(it.key, 1)}
                      hitSlop={6}
                    >
                      <Ionicons name="chevron-down" size={20} color={i === order.length - 1 ? colors.surfaceHigh : colors.textMuted} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
            <View style={styles.actions}>
              <View style={styles.flex}>
                <Button label="Cancelar" variant="ghost" onPress={onClose} />
              </View>
              <View style={styles.flex}>
                <Button label="Guardar orden" icon="checkmark" onPress={() => onSave(order.map((x) => x.key))} />
              </View>
            </View>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(2,4,9,0.85)', justifyContent: 'center', padding: spacing.lg },
  card: {
    maxHeight: '92%',
    backgroundColor: colors.bgElevated,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: {
    height: ROW_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingRight: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowActive: { borderColor: colors.cyan, backgroundColor: colors.surfaceHigh, elevation: 0 },
  handle: { width: MIN_TOUCH, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
