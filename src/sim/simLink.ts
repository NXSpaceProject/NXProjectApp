import {DeviceKind, Flight} from '../protocol/devices';
import {Link} from '../session/link';
import {BenchFirmware, FlightFirmware, SimDevice} from './firmware';

const STEP_MS = 20;
const BLE_PACKET = 20;

/** Forma de curva de un grano BATES chico: subida rápida, meseta y caída. Entre 0 y 1. */
function thrustShape(t: number): number {
  const D = 1.9;
  if (t <= 0 || t >= D + 0.35) {
    return 0;
  }
  if (t < 0.12) {
    return t / 0.12;
  }
  if (t < D) {
    const x = (t - 0.12) / (D - 0.12);
    return 0.82 + 0.18 * Math.sin(Math.PI * Math.min(1, x * 1.15)) - 0.1 * x;
  }
  return 0.72 * (1 - (t - D) / 0.35);
}

export const DEMO_PEAK_GRAMS = 1850;

function bench(): BenchFirmware {
  const fw = new BenchFirmware();
  fw.broadcastMs = 100;
  let hotSince: number | null = null;
  let litAt: number | null = null;
  // Como en el video del 10/09/2021: el encendedor tarda en prender el grano.
  const delay = 1800 + Math.random() * 1200;
  fw.onIgnitionPin = high => {
    if (high) {
      hotSince = fw.now;
      litAt = null;
    } else if (litAt === null) {
      hotSince = null;
    }
  };
  fw.load = () => {
    if (hotSince !== null && litAt === null && fw.now - hotSince > delay) {
      litAt = fw.now;
    }
    const noise = (Math.random() - 0.5) * 1.2;
    const t = litAt === null ? 0 : (fw.now - litAt) / 1000;
    if (t > 3) {
      hotSince = null;
      litAt = null;
    }
    return DEMO_PEAK_GRAMS * thrustShape(t) + noise;
  };
  return fw;
}

/** Vuelo de demostración: el despegue ocurre solo, porque el firmware no recibe esa orden por BLE. */
const FLIGHT_PLAN: [number, number][] = [
  [20000, Flight.CHECK_ENGINE],
  [21000, Flight.LIFTOFF],
  [21200, Flight.ASCENDING],
  [31000, Flight.DESCENDING],
  [58000, Flight.LANDED],
];

function flight(): FlightFirmware {
  const fw = new FlightFirmware();
  const plan = [...FLIGHT_PLAN];
  const noise = (k: number) => (Math.random() - 0.5) * k;
  fw.accel = () => {
    const next = plan[0];
    if (next && fw.now >= next[0]) {
      plan.shift();
      setTimeout(() => fw.setState(next[1]), 0);
    }
    const t = fw.now;
    if (t >= 21000 && t < 23200) {
      return [noise(4), 68 + noise(8), noise(4)];
    }
    if (t >= 23200 && t < 31000) {
      return [noise(2), -3 + noise(2), noise(2)];
    }
    if (t >= 31000 && t < 58000) {
      return [2 + noise(6), 8.5 + noise(5), 1.5 + noise(6)];
    }
    return [0.35 + noise(0.08), 9.77 + noise(0.08), -0.42 + noise(0.08)];
  };
  return fw;
}

/**
 * Enlace de demostración. Junta y parte los mensajes igual que el módulo BT05:
 * paquetes de hasta 20 bytes sin respetar dónde termina cada mensaje.
 */
export function openSim(kind: DeviceKind): Link {
  const fw: SimDevice = kind === 'bench' ? bench() : flight();
  let out = '';
  fw.onTx = s => {
    out += s;
  };
  fw.setConnected(true);
  const link: Link = {
    id: `demo-${kind}`,
    name: 'Demo',
    onData: () => {},
    onClosed: () => {},
    write: async data => {
      fw.rx(data);
    },
    close: async () => {
      clearInterval(timer);
      fw.setConnected(false);
      link.onClosed();
    },
  };
  const timer = setInterval(() => {
    while (out) {
      const packet = out.slice(0, BLE_PACKET);
      out = out.slice(BLE_PACKET);
      link.onData(packet);
    }
    fw.tick(STEP_MS);
  }, STEP_MS);
  return link;
}
