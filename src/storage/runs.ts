import AsyncStorage from '@react-native-async-storage/async-storage';
import {Sample} from '../analysis/metrics';
import {createStore} from '../session/store';

export interface MotorInfo {
  name: string;
  propellantG?: number;
  totalG?: number;
  diameterMm?: number;
  lengthMm?: number;
}

export interface Run {
  id: string;
  source: 'ble' | 'demo' | 'csv';
  startedAt: number;
  /** Mientras graba se guarda como `incomplete`: si la app muere, el dato queda bien rotulado. */
  status: 'complete' | 'aborted' | 'incomplete';
  samples: Sample[];
  motor: MotorInfo;
}

/** Más de 15 minutos a 50 ms. Un registro enorme no se puede dibujar ni volver a leer del disco. */
export const MAX_SAMPLES = 20000;

const PREFIX = 'nx.run.';

export const runsStore = createStore<{loaded: boolean; runs: Run[]; failed: boolean}>({
  loaded: false,
  runs: [],
  failed: false,
});

const isRun = (r: unknown): r is Run => {
  const x = r as Run;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.startedAt === 'number' &&
    typeof x.motor?.name === 'string' &&
    Array.isArray(x.samples) &&
    x.samples.length <= MAX_SAMPLES &&
    x.samples.every(s => Number.isFinite(s?.t) && Number.isFinite(s?.g))
  );
};

export async function loadRuns(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(PREFIX));
    const found = keys.length ? await AsyncStorage.getMany(keys) : {};
    const runs: Run[] = [];
    for (const raw of Object.values(found)) {
      try {
        const r: unknown = JSON.parse(raw ?? 'null');
        if (isRun(r)) {
          runs.push(r);
        }
      } catch {
        // Un registro dañado no puede impedir que se lean los demás.
      }
    }
    // Lo que ya se grabó en esta sesión manda sobre lo leído del disco.
    const live = runsStore.get().runs;
    const merged = [...live, ...runs.filter(r => !live.some(l => l.id === r.id))];
    merged.sort((a, b) => b.startedAt - a.startedAt);
    runsStore.set({loaded: true, runs: merged});
  } catch {
    runsStore.set({loaded: true, failed: true});
  }
}

export async function saveRun(run: Run): Promise<void> {
  const {runs} = runsStore.get();
  const at = runs.findIndex(r => r.id === run.id);
  runsStore.set({
    runs: at < 0 ? [run, ...runs] : runs.map(r => (r.id === run.id ? run : r)),
  });
  try {
    await AsyncStorage.setItem(PREFIX + run.id, JSON.stringify(run));
    runsStore.set({failed: false});
  } catch {
    runsStore.set({failed: true});
  }
}

export async function deleteRun(id: string): Promise<void> {
  runsStore.set({runs: runsStore.get().runs.filter(r => r.id !== id)});
  await AsyncStorage.removeItem(PREFIX + id).catch(() => {});
}

export const newRunId = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
