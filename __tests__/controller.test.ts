import {Link} from '../src/session/link';

const mockDisk: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockDisk[k] ?? null,
    setItem: async (k: string, v: string) => {
      mockDisk[k] = v;
    },
    removeItem: async (k: string) => {
      delete mockDisk[k];
    },
    getAllKeys: async () => Object.keys(mockDisk),
    getMany: async (ks: string[]) => Object.fromEntries(ks.map(k => [k, mockDisk[k] ?? null])),
  },
}));

const mockBle: {open: () => Promise<Link>; found: string[]} = {
  open: async () => {
    throw new Error('sin equipo');
  },
  found: ['aa'],
};
jest.mock('../src/ble/bleLink', () => ({
  BleError: class extends Error {},
  prepareBle: async () => {},
  scan: (onFound: (d: object) => void) => {
    mockBle.found.forEach(id => onFound({id, name: 'BT05', rssi: -50, known: true}));
    return () => {};
  },
  openBle: () => mockBle.open(),
}));

import {analyze} from '../src/analysis/metrics';
import {Bench} from '../src/protocol/devices';
import * as c from '../src/session/controller';
import {BenchFirmware, FlightFirmware, SimDevice} from '../src/sim/firmware';
import {loadRuns, runsStore} from '../src/storage/runs';
import {settingsStore} from '../src/storage/settings';

jest.useFakeTimers();
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** Enlace BLE falso sobre un equipo simulado que sigue vivo aunque se corte. */
function plug(dev: SimDevice) {
  const sent: string[] = [];
  let current: Link | null = null;
  setInterval(() => dev.tick(20), 20);
  dev.onTx = s => current?.onData(s);
  mockBle.open = async () => {
    dev.setConnected(true);
    const l: Link = {
      id: 'aa',
      name: 'BT05',
      onData: () => {},
      onClosed: () => {},
      write: async s => {
        sent.push(s);
        dev.rx(s);
      },
      close: async () => cut(),
    };
    current = l;
    return l;
  };
  const cut = () => {
    const l = current;
    current = null;
    dev.setConnected(false);
    l?.onClosed();
  };
  return {sent, cut};
}

/** Conectar y elegir el módulo de la lista, como la primera vez. */
async function link(target: 'bench' | 'flight') {
  c.connect(target);
  await wait(50);
  c.choose(c.app.get().found[0]);
}

afterEach(async () => {
  await c.declareSafe();
  jest.clearAllTimers();
  settingsStore.set({known: {}, cutoffS: 15, countdownS: 5});
});

test('demo: ensayo completo de punta a punta, guardado y analizable', async () => {
  c.connect('bench', true);
  await wait(4000);
  expect(c.app.get()).toMatchObject({phase: 'online', kind: 'bench'});
  expect(c.app.get().bench.device).toBe(Bench.READY);
  c.startCountdown({name: 'NX-05', propellantG: 45});
  await wait(4500);
  expect(c.app.get().countdownEnds).not.toBeNull();
  expect(c.app.get().bench.igniter).toBe('safe');
  await wait(1500);
  expect(c.app.get().bench.igniter).toBe('live');
  await wait(9000);
  expect(c.app.get().bench.device).toBe(Bench.ENDED);
  const saved = runsStore.get().runs[0];
  expect(saved).toMatchObject({source: 'demo', status: 'complete', motor: {name: 'NX-05'}});
  expect(analyze(saved.samples)!.peakN).toBeGreaterThan(12);
  expect(c.app.get().resultId).toBe(saved.id);

  runsStore.set({runs: []});
  await loadRuns();
  expect(runsStore.get().runs[0].samples).toEqual(saved.samples);
});

test('cancelar la cuenta regresiva: nunca sale NX+SS=3', async () => {
  const dev = new BenchFirmware();
  const {sent} = plug(dev);
  await link('bench');
  await wait(9000);
  expect(c.app.get().phase).toBe('online');
  c.startCountdown({name: ''});
  await wait(4000);
  c.cancelCountdown();
  await wait(5000);
  expect(sent.some(s => s.includes('SS=3'))).toBe(false);
});

test('algo se apoya en la celda durante la cuenta: se cancela sola', async () => {
  const dev = new BenchFirmware();
  let g = 0;
  dev.load = () => g;
  const {sent} = plug(dev);
  await link('bench');
  await wait(9000);
  c.startCountdown({name: ''});
  await wait(2000);
  g = 30;
  await wait(5000);
  expect(c.app.get()).toMatchObject({countdownEnds: null, fireBlock: 'cellRange'});
  expect(sent.some(s => s.includes('SS=3'))).toBe(false);
});

test('el encendedor no prende: corta solo a los 15 s', async () => {
  const dev = new BenchFirmware();
  plug(dev);
  await link('bench');
  await wait(9000);
  c.startCountdown({name: ''});
  await wait(6000);
  expect(dev.pin).toBe(true);
  await wait(13000);
  expect(dev.pin).toBe(true);
  await wait(3000);
  expect(dev.pin).toBe(false);
  expect(c.app.get().bench).toMatchObject({device: Bench.ABORTED, igniter: 'safe'});
  expect(c.app.get().run).toBeNull();
});

test('se corta el BLE con el encendedor vivo: alerta, y ABORTAR sale primero al volver', async () => {
  const dev = new BenchFirmware();
  const p = plug(dev);
  await link('bench');
  await wait(9000);
  c.startCountdown({name: ''});
  await wait(6500);
  expect(dev.pin).toBe(true);

  const reopen = mockBle.open;
  mockBle.open = async () => {
    throw new Error('fuera de alcance');
  };
  p.cut();
  await wait(60000);
  expect(c.app.get()).toMatchObject({phase: 'reconnecting', bench: {igniter: 'unknown'}});
  c.abort();
  p.sent.length = 0;
  mockBle.open = reopen;
  await wait(4000);
  expect(p.sent[0]).toBe('\nNX+SS=7\n');
  expect(dev.pin).toBe(false);
  expect(c.app.get()).toMatchObject({phase: 'online', bench: {igniter: 'safe', device: Bench.ABORTED}});
});

test('se corta durante el quemado y vuelve: un solo ensayo, sin reencender', async () => {
  const dev = new BenchFirmware();
  let g = 0;
  dev.load = () => g;
  const pins: boolean[] = [];
  dev.onIgnitionPin = h => pins.push(h);
  const p = plug(dev);
  await link('bench');
  await wait(9000);
  runsStore.set({runs: []});
  c.startCountdown({name: ''});
  await wait(6500);
  g = 900;
  await wait(1500);
  p.cut();
  await wait(1500);
  await wait(1500);
  g = 0;
  await wait(4000);
  expect(pins).toEqual([true, false]);
  expect(runsStore.get().runs).toHaveLength(1);
  expect(runsStore.get().runs[0]).toMatchObject({status: 'complete', source: 'ble'});
});

test('pedí el banco pero contesta la computadora de vuelo: no se le manda ningún salto de línea', async () => {
  const dev = new FlightFirmware();
  const {sent} = plug(dev);
  await link('bench');
  await wait(9000);
  expect(c.app.get()).toMatchObject({phase: 'online', kind: 'flight'});
  expect(sent.join('')).toBe('NX+STATENX+LOGS');
  expect(c.flightCsv()).toContain('ax_ms2');
});

test('pedí la computadora de vuelo pero es el banco: no se escribe nada', async () => {
  const {sent} = plug(new BenchFirmware());
  await link('flight');
  await wait(9000);
  expect(c.app.get()).toMatchObject({phase: 'off', issue: 'notFlight'});
  expect(sent).toEqual([]);
});

test('con dos BT05 a la vista se pregunta', async () => {
  mockBle.found = ['aa', 'bb'];
  plug(new BenchFirmware());
  c.connect('bench');
  await wait(5000);
  expect(c.app.get().phase).toBe('scanning');
  expect(c.app.get().found).toHaveLength(2);
  mockBle.found = ['aa'];
});

test('un BT05 nuevo no se conecta solo; una vez que contestó como banco, sí', async () => {
  const {sent} = plug(new BenchFirmware());
  c.connect('bench');
  await wait(9000);
  expect(c.app.get().phase).toBe('scanning');
  expect(sent).toEqual([]);

  c.choose(c.app.get().found[0]);
  await wait(9000);
  expect(c.app.get().phase).toBe('online');
  expect(settingsStore.get().known).toEqual({aa: 'bench'});

  await c.disconnect();
  c.connect('bench');
  await wait(9000);
  expect(c.app.get().phase).toBe('online');
});

test('con dos bancos guardados se vuelve a preguntar', async () => {
  settingsStore.set({known: {aa: 'bench', bb: 'bench'}});
  plug(new BenchFirmware());
  c.connect('bench');
  await wait(5000);
  expect(c.app.get().phase).toBe('scanning');
});

test('un módulo que no contesta como banco no queda guardado', async () => {
  const mute = new BenchFirmware();
  mute.rx = () => {};
  plug(mute);
  await link('bench');
  await wait(15000);
  expect(settingsStore.get().known).toEqual({});
});

test('un registro dañado no se carga ni tapa a los demás', async () => {
  const good = {id: 'ok', source: 'csv', startedAt: 1, status: 'complete', motor: {name: ''}, samples: [{t: 0, g: 1}]};
  mockDisk['nx.run.ok'] = JSON.stringify(good);
  mockDisk['nx.run.nulo'] = JSON.stringify({...good, id: 'nulo', samples: [null]});
  mockDisk['nx.run.enorme'] = JSON.stringify({...good, id: 'enorme', samples: Array(20001).fill({t: 0, g: 1})});
  runsStore.set({runs: []});
  await loadRuns();
  const ids = runsStore.get().runs.map(r => r.id);
  expect(ids).toContain('ok');
  expect(ids).not.toContain('nulo');
  expect(ids).not.toContain('enorme');
});
