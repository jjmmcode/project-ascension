import { useCallback, useRef, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { AppText, Button, Card, Screen } from '@/components/ui';
import { useProfileStore } from '@/stores/profileStore';
import { colors, spacing } from '@/theme';
import {
  InBodyCard,
  MaintenanceCard,
  ManualDayCard,
  TargetsCard,
  TodayCard,
  WeekCard,
  WeightCard,
} from '@/features/nutrition/NutritionCards';
import { loadNutritionView, setHealthConnectState, syncHealthConnect, type NutritionView } from '@/services/nutrition';
import {
  grantedReadTypes,
  healthConnectAvailability,
  healthConnectSource,
  openHealthConnect,
  requestHealthConnectAccess,
  type HealthConnectAvailability,
} from '@/services/healthConnect';

/** Sincroniza solo si la última fue hace más de 10 minutos (al abrir la pestaña). */
const AUTO_SYNC_MS = 10 * 60_000;

const ago = (iso: string | null) => {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
};

export default function NutritionScreen() {
  const db = useSQLiteContext();
  const profile = useProfileStore((s) => s.profile);
  const refresh = useProfileStore((s) => s.refresh);
  const [view, setView] = useState<NutritionView | null>(null);
  const [availability, setAvailability] = useState<HealthConnectAvailability | null>(null);
  const [granted, setGranted] = useState<boolean | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const load = useCallback(async () => {
    if (!profile) return null;
    const v = await loadNutritionView(db, profile.id);
    setView(v);
    return v;
  }, [db, profile]);

  const sync = useCallback(
    async (manual: boolean) => {
      if (!profile || syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      try {
        const r = await syncHealthConnect(db, profile.id, healthConnectSource);
        await refresh(db);
        if (manual) {
          const parts = [
            r.daysUpdated ? `${r.daysUpdated} día${r.daysUpdated === 1 ? '' : 's'} actualizado${r.daysUpdated === 1 ? '' : 's'}` : null,
            r.daysRemoved ? `${r.daysRemoved} día${r.daysRemoved === 1 ? '' : 's'} sin comidas eliminado${r.daysRemoved === 1 ? '' : 's'}` : null,
            r.weightsImported ? `${r.weightsImported} peso${r.weightsImported === 1 ? '' : 's'} importado${r.weightsImported === 1 ? '' : 's'}` : null,
          ].filter(Boolean);
          setMessage(parts.length ? parts.join(' · ') : 'Todo estaba al día.');
        }
      } catch (e) {
        setMessage(`No se pudo sincronizar: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        syncingRef.current = false;
        setSyncing(false);
        await load();
      }
    },
    [db, profile, refresh, load],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const v = await load();
        const avail = await healthConnectAvailability();
        if (!active) return;
        setAvailability(avail);
        if (avail !== 'available') return;
        const types = await grantedReadTypes().catch(() => [] as string[]);
        const ok = types.includes('Nutrition');
        if (!active) return;
        setGranted(ok);
        if (ok && v?.healthConnect.connected) {
          const last = v.healthConnect.lastSyncAt ? Date.parse(v.healthConnect.lastSyncAt) : 0;
          if (Date.now() - last > AUTO_SYNC_MS) void sync(false);
        }
      })();
      return () => {
        active = false;
      };
    }, [load, sync]),
  );

  const connect = async () => {
    if (!profile) return;
    try {
      const ok = await requestHealthConnectAccess();
      setGranted(ok);
      if (!ok) {
        Alert.alert('Sin permiso', 'Ascension necesita leer «Nutrición» para traer tus comidas de Fitia. Puedes activarlo en Health Connect → Permisos de apps.');
        return;
      }
      await setHealthConnectState(db, profile.id, { connected: true, lastSyncAt: null });
      await sync(true);
    } catch (e) {
      Alert.alert('Health Connect', e instanceof Error ? e.message : String(e));
    }
  };

  const disconnect = async () => {
    if (!profile) return;
    await setHealthConnectState(db, profile.id, { connected: false, lastSyncAt: view?.healthConnect.lastSyncAt ?? null });
    setMessage('Sincronización pausada. Tus datos ya importados se conservan.');
    await load();
  };

  const hc = view?.healthConnect;
  const linked = !!hc?.connected && granted === true;

  return (
    <Screen title="Nutrición" subtitle="Combustible">
      <Card title="Health Connect · Fitia" accent={colors.module.nutrition}>
        {availability === 'unavailable' ? (
          <AppText variant="caption">Health Connect no está disponible en este dispositivo. Usa el registro manual de abajo.</AppText>
        ) : availability === 'needs_update' ? (
          <>
            <AppText variant="caption">Health Connect necesita actualizarse desde Google Play.</AppText>
            <Button
              label="Abrir Google Play"
              icon="open-outline"
              variant="secondary"
              onPress={() => void Linking.openURL('market://details?id=com.google.android.apps.healthdata')}
            />
          </>
        ) : linked ? (
          <>
            <AppText variant="body">
              Conectado. Última sincronización: {ago(hc?.lastSyncAt ?? null)}.
            </AppText>
            <AppText variant="caption" color={colors.textFaint}>
              Solo lectura: comidas, agua y peso que escribe Fitia. Se sincroniza solo al abrir esta pestaña.
            </AppText>
            {message ? <AppText variant="caption" color={colors.cyan}>{message}</AppText> : null}
            <View style={{ gap: spacing.sm }}>
              <Button label="Sincronizar ahora" icon="sync" onPress={() => void sync(true)} loading={syncing} />
              <Button label="Permisos en Health Connect" icon="settings-outline" variant="ghost" onPress={openHealthConnect} />
              <Button label="Pausar sincronización" variant="ghost" onPress={disconnect} />
            </View>
          </>
        ) : (
          <>
            <AppText variant="body">Trae tus comidas de Fitia sin volver a anotarlas.</AppText>
            <AppText variant="caption">
              Ascension leerá (nunca escribirá) tus comidas, agua y peso desde Health Connect. Fitia ya los guarda ahí.
            </AppText>
            {message ? <AppText variant="caption" color={colors.cyan}>{message}</AppText> : null}
            <Button label="Conectar Health Connect" icon="link" onPress={connect} loading={syncing} disabled={availability == null} />
          </>
        )}
      </Card>
      {view ? (
        <>
          <TodayCard view={view} />
          <WeekCard view={view} onChanged={() => void load()} />
          <MaintenanceCard view={view} onChanged={() => void load()} />
          <WeightCard view={view} onChanged={() => void load().then(() => refresh(db))} />
          <InBodyCard view={view} onChanged={() => void load().then(() => refresh(db))} />
          <TargetsCard view={view} onChanged={() => void load()} />
          <ManualDayCard view={view} onChanged={() => void load()} />
        </>
      ) : null}
    </Screen>
  );
}
