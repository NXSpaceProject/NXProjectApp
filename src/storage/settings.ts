import AsyncStorage from '@react-native-async-storage/async-storage';
import {DeviceKind} from '../protocol/devices';
import {createStore} from '../session/store';
import {MotorInfo} from './runs';

export interface Settings {
  lang: 'es' | 'en';
  theme: 'light' | 'blue';
  /** Cuenta regresiva antes de mandar el encendido, en segundos. */
  countdownS: number;
  /** Segundos con el encendedor activo y sin empuje antes de abortar solo. 0 = nunca. */
  cutoffS: number;
  /** Qué equipo resultó ser cada módulo BLE, por id. */
  known: Record<string, DeviceKind>;
  /** Últimos datos de motor usados, para no volver a cargarlos. */
  motor: MotorInfo;
  /** Ítems tildados de la lista de la plataforma. */
  padChecks: string[];
}

const KEY = 'nx.settings';

export const defaults: Settings = {
  lang: 'es',
  theme: 'light',
  countdownS: 5,
  cutoffS: 15,
  known: {},
  motor: {name: ''},
  padChecks: [],
};

export const settingsStore = createStore<Settings>(defaults);

export async function loadSettings(): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      settingsStore.set(JSON.parse(raw) as Partial<Settings>);
    }
  } catch {
    // Con los valores por defecto la app funciona igual.
  }
}

export function updateSettings(patch: Partial<Settings>): void {
  settingsStore.set(patch);
  AsyncStorage.setItem(KEY, JSON.stringify(settingsStore.get())).catch(() => {});
}
