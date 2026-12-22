/**
 * Puente con Health Connect (Android). Solo lectura: nutrición, hidratación y peso.
 * Ascension nunca escribe en Health Connect. Este archivo usa el módulo nativo, así que no se
 * importa en las pruebas: la lógica de sincronización recibe una `HealthSource`.
 */
import { Platform } from 'react-native';
import {
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
  type Permission,
} from 'react-native-health-connect';
import type { HcNutrition, HcWater, HcWeight } from '@/features/nutrition/aggregate';
import type { HealthSource } from './nutrition';

export type HealthConnectAvailability = 'available' | 'needs_update' | 'unavailable';

const PERMISSIONS: Permission[] = [
  { accessType: 'read', recordType: 'Nutrition' },
  { accessType: 'read', recordType: 'Hydration' },
  { accessType: 'read', recordType: 'Weight' },
];

let ready = false;
async function ensureInit(): Promise<boolean> {
  if (ready) return true;
  ready = await initialize();
  return ready;
}

export async function healthConnectAvailability(): Promise<HealthConnectAvailability> {
  if (Platform.OS !== 'android') return 'unavailable';
  try {
    const status = await getSdkStatus();
    if (status === SdkAvailabilityStatus.SDK_AVAILABLE) return 'available';
    if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs_update';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** Permisos de lectura concedidos (Nutrition es el imprescindible). */
export async function grantedReadTypes(): Promise<string[]> {
  if (!(await ensureInit())) return [];
  const granted = await getGrantedPermissions();
  return granted
    .filter((p): p is Permission => 'recordType' in p && p.accessType === 'read')
    .map((p) => p.recordType);
}

/** Abre el diálogo de permisos de Health Connect. Devuelve true si se concedió nutrición. */
export async function requestHealthConnectAccess(): Promise<boolean> {
  if (!(await ensureInit())) return false;
  const granted = await requestPermission(PERMISSIONS);
  return granted.some((p) => 'recordType' in p && p.recordType === 'Nutrition' && p.accessType === 'read');
}

export const openHealthConnect = () => openHealthConnectSettings();

async function readAll<T>(type: 'Nutrition' | 'Hydration' | 'Weight', startTime: string, endTime: string, map: (r: any) => T | null): Promise<T[]> {
  await ensureInit();
  const out: T[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await readRecords(type, {
      timeRangeFilter: { operator: 'between', startTime, endTime },
      pageSize: 1000,
      pageToken,
    });
    for (const r of res.records) {
      const v = map(r);
      if (v) out.push(v);
    }
    pageToken = res.pageToken || undefined;
    if (!pageToken) break;
  }
  return out;
}

const grams = (m?: { inGrams: number }) => (m && Number.isFinite(m.inGrams) ? m.inGrams : 0);

/** Fuente real: lee de Health Connect y lo pasa al formato interno. */
export const healthConnectSource: HealthSource = {
  readNutrition: (s, e) =>
    readAll<HcNutrition>('Nutrition', s, e, (r) => ({
      id: r.metadata?.id ?? `${r.startTime}-${r.name ?? ''}`,
      startTime: r.startTime,
      kcal: r.energy?.inKilocalories ?? 0,
      proteinG: grams(r.protein),
      carbsG: grams(r.totalCarbohydrate),
      fatG: grams(r.totalFat),
      fiberG: grams(r.dietaryFiber),
      origin: r.metadata?.dataOrigin ?? 'desconocido',
    })),
  readHydration: (s, e) =>
    readAll<HcWater>('Hydration', s, e, (r) => ({
      id: r.metadata?.id ?? `${r.startTime}-w`,
      startTime: r.startTime,
      ml: r.volume?.inMilliliters ?? 0,
    })),
  readWeights: (s, e) =>
    readAll<HcWeight>('Weight', s, e, (r) =>
      r.metadata?.id && r.weight?.inKilograms
        ? { id: r.metadata.id, time: r.time, kg: r.weight.inKilograms, origin: r.metadata.dataOrigin ?? 'desconocido' }
        : null,
    ),
};
