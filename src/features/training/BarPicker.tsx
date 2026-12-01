import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText, Button, TextField } from '@/components/ui';
import { colors, MIN_TOUCH, radius, spacing } from '@/theme';
import { formatNumber, parseDecimal } from '@/lib/numbers';

/**
 * Selector de cómo se anota el peso en un ejercicio con barra. Es un modal propio porque
 * el aviso nativo de Android muestra como máximo 3 botones y escondía opciones.
 * Valor: 0 = peso total (barra fija o incluida); >0 = discos + barra de ese peso.
 */
export function BarPicker({
  visible,
  exerciseName,
  current,
  onPick,
  onClose,
}: {
  visible: boolean;
  exerciseName: string;
  current: number | null;
  onPick: (kg: number) => void;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setCustom('');
      setError(null);
    }
  }, [visible]);

  const options: Array<{ kg: number; label: string; hint: string }> = [
    { kg: 0, label: 'Peso total', hint: 'Barras fijas o con el peso ya incluido: anotas el número que marca.' },
    { kg: 20, label: 'Discos + barra de 20 kg', hint: 'Barra olímpica: anotas solo los discos.' },
    { kg: 15, label: 'Discos + barra de 15 kg', hint: 'Barra olímpica de mujer.' },
    { kg: 10, label: 'Discos + barra de 10 kg', hint: 'Barras cortas o EZ livianas.' },
  ];
  const selected = current ?? 0;
  const isCustom = !options.some((o) => o.kg === selected);

  const saveCustom = () => {
    const v = parseDecimal(custom);
    if (v == null || Number.isNaN(v) || v <= 0 || v > 40) {
      setError('Escribe un peso de barra entre 1 y 40 kg');
      return;
    }
    onPick(v);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar">
        <Pressable style={styles.card} onPress={() => undefined}>
          <AppText variant="title">¿Cómo anotas el peso?</AppText>
          <AppText variant="caption" color={colors.textFaint}>
            {exerciseName}
          </AppText>
          {options.map((o) => {
            const on = o.kg === selected;
            return (
              <Pressable
                key={o.kg}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => onPick(o.kg)}
                style={[styles.option, on && styles.optionOn]}
              >
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.cyan : colors.textFaint} />
                <View style={styles.flex}>
                  <AppText variant="body">{o.label}</AppText>
                  <AppText variant="caption" color={colors.textFaint}>
                    {o.hint}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
          <View style={styles.customRow}>
            <View style={styles.flex}>
              <TextField
                label={isCustom ? `Otra barra (ahora ${formatNumber(selected)} kg)` : 'Otra barra'}
                unit="kg"
                value={custom}
                onChangeText={setCustom}
                keyboardType="decimal-pad"
                placeholder="Ej. 8"
                error={error ?? undefined}
              />
            </View>
            <Button label="Usar" variant="secondary" onPress={saveCustom} />
          </View>
          <Button label="Cancelar" variant="ghost" onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(2,4,9,0.8)', justifyContent: 'center', padding: spacing.lg },
  card: { backgroundColor: colors.bgElevated, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionOn: { borderColor: colors.cyan, backgroundColor: 'rgba(34,211,238,0.08)' },
  customRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  flex: { flex: 1, gap: 2 },
});
