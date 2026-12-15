import { useCallback, useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { AppText, Card, ChoiceChips } from '@/components/ui';
import { workoutsRepo } from '@/database/repositories/workouts';
import { getUnits } from '@/services/barbell';
import { byPeriod, type HistorySession, type PeriodPoint } from '@/features/training/records';
import { toUnit, type WeightUnit } from '@/features/training/units';
import { formatNumber } from '@/lib/numbers';
import { colors, spacing } from '@/theme';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const label = (key: string, period: 'week' | 'month') =>
  period === 'week' ? `${Number(key.slice(8, 10))}/${Number(key.slice(5, 7))}` : MONTHS[Number(key.slice(5, 7)) - 1]!;

/**
 * Progreso de un ejercicio por semana o por mes: barra = carga de la mejor serie (o reps/segundos si
 * no lleva peso), con la variación frente al periodo anterior.
 */
export function ProgressChart({ profileId, exerciseId }: { profileId: string; exerciseId: string }) {
  const db = useSQLiteContext();
  const { width } = useWindowDimensions();
  const [history, setHistory] = useState<HistorySession[]>([]);
  const [unit, setUnit] = useState<WeightUnit>('kg');
  const [period, setPeriod] = useState<'week' | 'month'>('week');

  useFocusEffect(
    useCallback(() => {
      void workoutsRepo.exerciseHistory(db, profileId, exerciseId).then(setHistory);
      void getUnits(db, profileId).then((u) => setUnit(u[exerciseId] ?? 'kg'));
    }, [db, profileId, exerciseId]),
  );

  const points = useMemo(() => byPeriod(history, period).slice(-12), [history, period]);
  if (!history.length) return null;

  const usesLoad = points.some((p) => Math.abs(p.bestLoadKg) > 0.05);
  const assisted = points.some((p) => p.bestLoadKg < -0.05);
  const value = (p: PeriodPoint) =>
    usesLoad ? (assisted ? -p.bestLoadKg : (toUnit(p.bestLoadKg, unit) ?? 0)) : p.bestEffort;
  const valueUnit = usesLoad ? (assisted ? 'kg asist.' : unit) : points[0]?.best?.exerciseType === 'time' ? 's' : 'reps';
  const values = points.map(value);
  const max = Math.max(...values, 1);
  const min = assisted ? Math.min(...values) : 0;

  const W = Math.min(width - spacing.md * 4, 520);
  const H = 160;
  const pad = 22;
  const bw = (W - pad) / Math.max(points.length, 1);
  const y = (v: number) => H - pad - ((v - (assisted ? min * 0.9 : 0)) / (max - (assisted ? min * 0.9 : 0) || 1)) * (H - pad * 2);

  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  const delta = last && prev ? value(last) - value(prev) : null;
  const better = delta != null && (assisted ? delta < 0 : delta > 0);
  const volDelta = last && prev && prev.volumeKg > 0 && last.volumeKg > 0 ? ((last.volumeKg - prev.volumeKg) / prev.volumeKg) * 100 : null;

  return (
    <Card title="Tu progreso" accent={colors.success}>
      <ChoiceChips
        label="Ver por"
        options={[
          { value: 'week', label: 'Semanas' },
          { value: 'month', label: 'Meses' },
        ]}
        value={period}
        onChange={(v) => setPeriod(v as 'week' | 'month')}
        color={colors.success}
      />
      <AppText variant="caption" color={colors.textFaint}>
        Barra: {usesLoad ? (assisted ? 'asistencia de tu mejor serie (más baja = mejor)' : 'carga de tu mejor serie') : 'tu mejor serie'} en {valueUnit}.
      </AppText>
      <View accessible accessibilityLabel={`Gráfico de progreso por ${period === 'week' ? 'semana' : 'mes'}`}>
        <Svg width={W} height={H}>
          <Line x1={pad} y1={H - pad} x2={W} y2={H - pad} stroke={colors.border} strokeWidth={1} />
          {points.map((p, i) => {
            const v = values[i]!;
            const top = y(v);
            const isLast = i === points.length - 1;
            return (
              <Rect
                key={p.key}
                x={pad + i * bw + bw * 0.15}
                y={top}
                width={bw * 0.7}
                height={Math.max(2, H - pad - top)}
                rx={3}
                fill={isLast ? colors.success : colors.primary}
                opacity={isLast ? 1 : 0.75}
              />
            );
          })}
          {points.map((p, i) => (
            <SvgText
              key={`l-${p.key}`}
              x={pad + i * bw + bw / 2}
              y={H - 6}
              fontSize={9}
              fill={colors.textFaint}
              textAnchor="middle"
            >
              {label(p.key, period)}
            </SvgText>
          ))}
          {points.map((p, i) => (
            <SvgText
              key={`v-${p.key}`}
              x={pad + i * bw + bw / 2}
              y={y(values[i]!) - 4}
              fontSize={9}
              fill={colors.text}
              textAnchor="middle"
            >
              {formatNumber(values[i]!, values[i]! < 10 ? 1 : 0)}
            </SvgText>
          ))}
        </Svg>
      </View>
      {last && prev ? (
        <AppText variant="caption" color={better ? colors.success : colors.textMuted}>
          {period === 'week' ? 'Esta semana vs la anterior' : 'Este mes vs el anterior'}: mejor serie{' '}
          {delta! >= 0 ? '+' : ''}
          {formatNumber(delta!, 1)} {valueUnit}
          {volDelta != null ? ` · volumen ${volDelta >= 0 ? '+' : ''}${formatNumber(volDelta, 0)} %` : ''} · {last.sessions} sesión
          {last.sessions === 1 ? '' : 'es'}
        </AppText>
      ) : (
        <AppText variant="caption" color={colors.textFaint}>
          Con más {period === 'week' ? 'semanas' : 'meses'} de registro verás la comparación con el periodo anterior.
        </AppText>
      )}
    </Card>
  );
}

