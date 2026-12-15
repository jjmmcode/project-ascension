import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { AppText, Card } from '@/components/ui';
import { monthKey, monthlyStats, type MonthStats } from '@/services/monthly';
import { formatNumber } from '@/lib/numbers';
import { colors, spacing } from '@/theme';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const name = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1]!;
const empty = (month: string): MonthStats => ({ month, sessions: 0, volumeKg: 0, records: 0 });

function Row({ label, a, b, unit = '', digits = 0 }: { label: string; a: number; b: number; unit?: string; digits?: number }) {
  const d = a - b;
  const pct = b > 0 ? (d / b) * 100 : null;
  return (
    <View style={styles.row}>
      <AppText style={styles.flex}>{label}</AppText>
      <AppText variant="heading">
        {formatNumber(a, digits)}
        {unit}
      </AppText>
      <AppText variant="caption" color={d > 0 ? colors.success : d < 0 ? colors.textMuted : colors.textFaint} style={styles.delta}>
        {b === 0 && a === 0 ? '—' : `${d >= 0 ? '+' : ''}${pct != null && unit ? `${formatNumber(pct, 0)} %` : formatNumber(d, digits)}`}
      </AppText>
    </View>
  );
}

/**
 * Comparación mensual: el mes en curso frente al anterior y, los primeros 7 días del mes, el
 * cierre del mes que terminó.
 */
export function MonthlyCard({ profileId }: { profileId: string }) {
  const db = useSQLiteContext();
  const [stats, setStats] = useState<Map<string, MonthStats> | null>(null);
  useFocusEffect(
    useCallback(() => {
      void monthlyStats(db, profileId).then(setStats);
    }, [db, profileId]),
  );
  if (!stats || !stats.size) return null;
  const now = new Date();
  const cur = monthKey(now);
  const prev = monthKey(now, -1);
  const prev2 = monthKey(now, -2);
  const showClosed = now.getDate() <= 7 && stats.has(prev);
  const block = (a: string, b: string, title: string) => {
    const A = stats.get(a) ?? empty(a);
    const B = stats.get(b) ?? empty(b);
    return (
      <View style={styles.block}>
        <AppText variant="label" color={colors.cyan}>
          {title}
        </AppText>
        <Row label="Sesiones" a={A.sessions} b={B.sessions} />
        <Row label="Volumen (peso × reps)" a={A.volumeKg / 1000} b={B.volumeKg / 1000} unit=" t" digits={1} />
        <Row label="Récords personales" a={A.records} b={B.records} />
      </View>
    );
  };
  return (
    <Card title="Resumen del mes" accent={colors.success}>
      {showClosed ? block(prev, prev2, `Cierre de ${name(prev)} vs ${name(prev2)}`) : null}
      {block(cur, prev, `${name(cur)} (en curso) vs ${name(prev)}`)}
      <AppText variant="caption" color={colors.textFaint}>
        La columna derecha es la diferencia con el mes anterior. En cada ejercicio puedes ver el detalle por semana o por mes.
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  delta: { minWidth: 56, textAlign: 'right' },
});
