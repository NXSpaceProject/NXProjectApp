import {Vibration} from 'react-native';
import {BleError, BleIssue, FoundDevice, openBle, prepareBle, scan} from '../ble/bleLink';
import {Bench, DeviceKind} from '../protocol/devices';
import {MessageParser, NXMessage} from '../protocol/messages';
import {openSim} from '../sim/simLink';
import {MAX_SAMPLES, MotorInfo, newRunId, Run, saveRun} from '../storage/runs';
import {settingsStore, updateSettings} from '../storage/settings';
import {BenchSession, BenchState, FireBlock, initialBench} from './BenchSession';
import {AccelSample, FlightSession, FlightState, initialFlight} from './FlightSession';
import {Direction, Link} from './link';
import {createStore} from './store';

export type Phase = 'off' | 'scanning' | 'connecting' | 'identifying' | 'online' | 'reconnecting';
export type Issue = BleIssue | 'scanFailed' | 'notFound' | 'notFlight' | 'lost';

export interface AppState {
  phase: Phase;
  /** Equipo que el usuario pidió conectar. */
  target: DeviceKind;
  /** Equipo que resultó ser. */
  kind: DeviceKind | null;
  demo: boolean;
  deviceName: string | null;
  found: FoundDevice[];
  issue: Issue | null;
  bench: BenchState;
  flight: FlightState;
  /** Ensayo que se está grabando. */
  run: Run | null;
  /** Último ensayo terminado en esta sesión. */
  resultId: string | null;
  countdownEnds: number | null;
  fireBlock: FireBlock | null;
}

export const app = createStore<AppState>({
  phase: 'off',
  target: 'bench',
  kind: null,
  demo: false,
  deviceName: null,
  found: [],
  issue: null,
  bench: initialBench,
  flight: initialFlight,
  run: null,
  resultId: null,
  countdownEnds: null,
  fireBlock: null,
});

export interface TraceLine {
  id: number;
  at: number;
  dir: Direction;
  text: string;
}
export const trace = createStore<{lines: TraceLine[]}>({lines: []});
const TRACE_MAX = 400;
let traceId = 0;
function log(dir: Direction, text: string): void {
  const line = {id: traceId++, at: Date.now(), dir, text};
  trace.set({lines: [...trace.get().lines.slice(1 - TRACE_MAX), line]});
}

/** Silencio tras el cual un mensaje sin terminador se da por completo. */
const IDLE_FLUSH_MS = 120;
const SCAN_MS = 12000;
/** La computadora de vuelo manda N+A= cada 1 s, o cada ~3 s si está en error. */
const LISTEN_MS = {flight: 5000, bench: 3200, knownBench: 1300};
const RECONNECT_TRIES = 20;

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** Cambia en cada conexión o desconexión: lo que quedó de la anterior se descarta. */
let gen = 0;
let link: Link | null = null;
let bench: BenchSession | null = null;
let flight: FlightSession | null = null;
let stopScan: (() => void) | null = null;
let abortWanted = false;
let countdown: ReturnType<typeof setInterval> | null = null;
let early: ((m: NXMessage) => void) | null = null;
let flightLog: AccelSample[] = [];

// ── Conexión ─────────────────────────────────────────────────────────────────

export async function connect(target: DeviceKind, demo = false): Promise<void> {
  if (app.get().bench.igniter !== 'safe') {
    return;
  }
  await dropLink();
  const mine = ++gen;
  app.set({
    target,
    demo,
    kind: null,
    issue: null,
    found: [],
    deviceName: null,
    fireBlock: null,
    bench: initialBench,
    flight: initialFlight,
    phase: demo ? 'connecting' : 'scanning',
  });
  if (demo) {
    await attach(openSim(target), mine, null);
    return;
  }
  try {
    await prepareBle();
  } catch (e) {
    if (mine === gen) {
      app.set({phase: 'off', issue: e instanceof BleError ? e.issue : 'scanFailed'});
    }
    return;
  }
  if (mine === gen) {
    search(mine);
  }
}

function search(mine: number): void {
  const stop = scan(
    d => {
      if (mine !== gen || app.get().phase !== 'scanning') {
        return;
      }
      const found = app.get().found.filter(x => x.id !== d.id);
      app.set({found: [...found, d].sort((a, b) => Number(b.known) - Number(a.known))});
      // Los BT05 se llaman todos igual: la primera vez se elige a mano. Después se conecta
      // solo, salvo que haya más de un equipo guardado de este tipo.
      const {known} = settingsStore.get();
      const {target} = app.get();
      if (known[d.id] === target && Object.values(known).filter(k => k === target).length === 1) {
        choose(d);
      }
    },
    () => {
      if (mine === gen) {
        endScan();
        app.set({phase: 'off', issue: 'scanFailed'});
      }
    },
  );
  const end = setTimeout(() => {
    endScan();
    if (app.get().found.length === 0) {
      app.set({phase: 'off', issue: 'notFound'});
    }
  }, SCAN_MS);
  stopScan = () => {
    clearTimeout(end);
    stop();
  };
}

function endScan(): void {
  stopScan?.();
  stopScan = null;
}

export async function choose(d: FoundDevice): Promise<void> {
  if (app.get().phase !== 'scanning') {
    return;
  }
  const mine = gen;
  endScan();
  app.set({phase: 'connecting', deviceName: d.name});
  try {
    const opened = await openBle(d.id, d.name);
    if (mine === gen) {
      await attach(opened, mine, null);
    } else {
      await opened.close();
    }
  } catch (e) {
    if (mine === gen) {
      app.set({phase: 'off', issue: e instanceof BleError ? e.issue : 'connectFailed'});
    }
  }
}

/** `resume` trae el tipo de equipo cuando es una reconexión: ahí no hay nada que averiguar. */
async function attach(opened: Link, mine: number, resume: DeviceKind | null): Promise<void> {
  link = opened;
  const parser = new MessageParser();
  let idle: ReturnType<typeof setTimeout> | undefined;
  opened.onData = data => {
    if (mine !== gen) {
      return;
    }
    log('rx', data);
    parser.push(data).forEach(onMessage);
    clearTimeout(idle);
    if (parser.pending) {
      idle = setTimeout(() => parser.flush().forEach(onMessage), IDLE_FLUSH_MS);
    }
  };
  opened.onClosed = () => {
    clearTimeout(idle);
    if (mine === gen) {
      onLost(opened);
    }
  };
  log('info', `${opened.name} · ${opened.id}`);

  let kind = resume;
  if (!kind) {
    app.set({phase: 'identifying', deviceName: opened.name});
    kind = await identify(opened);
    if (mine !== gen) {
      return;
    }
    if (!kind) {
      await disconnect();
      app.set({issue: 'notFlight'});
      return;
    }
  }
  const remember = (is: DeviceKind) => {
    if (!app.get().demo) {
      updateSettings({known: {...settingsStore.get().known, [opened.id]: is}});
    }
  };

  const write = (data: string): Promise<void> => {
    log('tx', data);
    return opened.write(data);
  };
  app.set({phase: 'online', kind, issue: null});
  if (kind === 'flight') {
    remember('flight');
    flightLog = [];
    flight = new FlightSession(write, s => mine === gen && app.set({flight: s}));
    await flight.start();
    return;
  }
  bench = new BenchSession(
    write,
    s => mine === gen && app.set({bench: s}),
    resume ? app.get().bench : undefined,
  );
  if (abortWanted) {
    // Primero el abort; las preguntas vienen después.
    abortWanted = false;
    await bench.abort();
  }
  // Que sea el banco pudo salir de una espera sin respuesta: se guarda recién cuando contesta como tal.
  if (mine === gen && (await bench.start()) && mine === gen) {
    remember('bench');
  }
}

/**
 * Los dos equipos se anuncian como BT05 y mandarle a uno el comando del otro hace
 * daño: un `\n` deja sorda a la computadora de vuelo, y un NX+STATE sin preparar
 * puede encender el banco. Así que primero se escucha sin escribir nada.
 */
function identify(opened: Link): Promise<DeviceKind | null> {
  const {target, demo} = app.get();
  const knownBench = demo || settingsStore.get().known[opened.id] === 'bench';
  const wait = target === 'flight' ? LISTEN_MS.flight : knownBench ? LISTEN_MS.knownBench : LISTEN_MS.bench;
  return new Promise(resolve => {
    const done = (k: DeviceKind | null) => {
      clearTimeout(timer);
      early = null;
      resolve(k);
    };
    const timer = setTimeout(() => done(target === 'bench' ? 'bench' : null), wait);
    early = m => {
      if (m.type === 'accel') {
        done('flight');
      } else if (m.type === 'thrust' || m.type === 'cell' || m.type === 'rate') {
        done('bench');
      }
    };
  });
}

async function onLost(opened: Link): Promise<void> {
  log('info', 'enlace cortado');
  cancelCountdown();
  const {kind} = app.get();
  const state = bench?.close();
  bench = null;
  flight?.close();
  flight = null;
  link = null;
  if (state) {
    app.set({bench: state});
    abortWanted = abortWanted || state.abort === 'unconfirmed';
  }
  if (!kind) {
    app.set({phase: 'off', issue: 'connectFailed'});
    return;
  }
  Vibration.vibrate([0, 300, 150, 300]);
  const mine = ++gen;
  app.set({phase: 'reconnecting', issue: 'lost'});
  // Con el encendedor posiblemente vivo no se deja de intentar nunca.
  for (let i = 0; i < RECONNECT_TRIES || app.get().bench.igniter !== 'safe'; i++) {
    await sleep(i === 0 ? 300 : 1500);
    if (mine !== gen) {
      return;
    }
    try {
      const again = await openBle(opened.id, opened.name);
      if (mine !== gen) {
        await again.close();
        return;
      }
      await attach(again, mine, kind);
      return;
    } catch {
      log('info', `reintento ${i + 1}`);
    }
  }
  closeRun('incomplete');
  app.set({phase: 'off', kind: null, issue: 'lost'});
}

async function dropLink(): Promise<void> {
  gen++;
  endScan();
  cancelCountdown();
  early = null;
  const state = bench?.close();
  bench = null;
  flight?.close();
  flight = null;
  const old = link;
  link = null;
  if (state) {
    app.set({bench: state});
  }
  await old?.close();
}

export async function disconnect(): Promise<void> {
  await dropLink();
  closeRun('incomplete');
  abortWanted = false;
  app.set({
    phase: 'off',
    kind: null,
    found: [],
    issue: null,
    fireBlock: null,
    flight: initialFlight,
    bench: app.get().bench.igniter === 'safe' ? initialBench : app.get().bench,
  });
}

/** El operador confirma que cortó la energía del encendedor a mano. */
export async function declareSafe(): Promise<void> {
  app.set({bench: initialBench});
  await disconnect();
}

// ── Mensajes ─────────────────────────────────────────────────────────────────

function onMessage(m: NXMessage): void {
  if (early) {
    early(m);
    return;
  }
  if (bench) {
    const before = app.get().bench.device;
    bench.receive(m);
    record(m, before);
    watch();
  } else if (flight) {
    flight.receive(m);
    if (m.type === 'accel') {
      const {accel} = flight.snapshot;
      if (accel) {
        flightLog.push(accel);
      }
    }
  }
}

// ── Grabación ────────────────────────────────────────────────────────────────

function beginRun(): Run {
  const {demo, bench: b} = app.get();
  const run: Run = {
    id: newRunId(),
    source: demo ? 'demo' : 'ble',
    startedAt: b.firedAt ?? Date.now(),
    status: 'incomplete',
    samples: [],
    motor: settingsStore.get().motor,
  };
  app.set({run, resultId: null});
  return run;
}

function record(m: NXMessage, before: number | null): void {
  if (m.type === 'thrust') {
    if (Number.isNaN(m.time) || Number.isNaN(m.grams)) {
      return;
    }
    const run = app.get().run ?? beginRun();
    if (run.samples.length >= MAX_SAMPLES) {
      return;
    }
    const next = {...run, samples: [...run.samples, {t: m.time, g: m.grams}]};
    app.set({run: next});
    // La SD del banco está deshabilitada: el teléfono es la única copia.
    saveRun(next);
    return;
  }
  if (m.type !== 'state') {
    return;
  }
  if ((m.value === Bench.IGNITION || m.value === Bench.BURNING) && !app.get().run) {
    beginRun();
  }
  if (m.value === Bench.IGNITION && before !== Bench.IGNITION) {
    Vibration.vibrate(500);
  }
  if (m.value === Bench.ENDED) {
    closeRun('complete');
  } else if (m.value === Bench.ABORTED) {
    closeRun('aborted');
  } else if (m.value === Bench.READY || m.value === Bench.ERROR || m.value === Bench.SD_ERROR) {
    closeRun('incomplete');
  }
}

function closeRun(status: Run['status']): void {
  const {run} = app.get();
  if (!run) {
    return;
  }
  app.set({run: null});
  // Un encendido abortado antes del empuje no tiene curva que guardar.
  if (run.samples.length) {
    saveRun({...run, status});
    app.set({resultId: run.id});
  }
}

// ── Encendido y aborto ───────────────────────────────────────────────────────

export function startCountdown(motor: MotorInfo): void {
  const session = bench;
  if (!session || countdown) {
    return;
  }
  const block = session.fireBlock();
  if (block) {
    app.set({fireBlock: block});
    return;
  }
  updateSettings({motor});
  const ends = Date.now() + settingsStore.get().countdownS * 1000;
  app.set({countdownEnds: ends, fireBlock: null, resultId: null});
  countdown = setInterval(() => {
    // `busy` es solo la lectura periódica en curso: no invalida la cuenta.
    const now = session.fireBlock();
    if (now && now !== 'busy') {
      cancelCountdown();
      app.set({fireBlock: now});
    } else if (Date.now() >= ends) {
      cancelCountdown();
      session.fire().then(result => {
        app.set({fireBlock: result});
        watch();
      });
    }
  }, 100);
}

export function cancelCountdown(): void {
  if (countdown) {
    clearInterval(countdown);
    countdown = null;
    app.set({countdownEnds: null});
  }
}

export function abort(): void {
  cancelCountdown();
  Vibration.vibrate(200);
  if (bench) {
    bench.abort();
  } else {
    abortWanted = true;
    app.set({bench: {...app.get().bench, abort: 'unconfirmed'}});
  }
}

let watcher: ReturnType<typeof setInterval> | null = null;

/** Vigila el encendedor: corta si no hay empuje a tiempo e insiste si el abort no se confirmó. */
function watch(): void {
  if (watcher || app.get().bench.igniter === 'safe') {
    return;
  }
  watcher = setInterval(() => {
    const {igniter, firedAt, abort: status} = app.get().bench;
    if (igniter === 'safe') {
      clearInterval(watcher!);
      watcher = null;
      return;
    }
    if (!bench) {
      return;
    }
    const {cutoffS} = settingsStore.get();
    const late = cutoffS > 0 && firedAt !== null && Date.now() - firedAt > cutoffS * 1000;
    if (status === 'unconfirmed' || (status === 'idle' && late)) {
      bench.abort();
    }
  }, 250);
}

export const tare = (): Promise<boolean> => bench?.tare() ?? Promise.resolve(false);
export const setRate = (high: boolean): Promise<boolean> =>
  bench?.setRate(high) ?? Promise.resolve(false);
export function reboot(): Promise<boolean> {
  app.set({resultId: null, fireBlock: null});
  return bench?.reboot() ?? Promise.resolve(false);
}

// ── Vuelo ────────────────────────────────────────────────────────────────────

export const resetPeak = (): void => flight?.resetPeak();

export function flightCsv(): string | null {
  if (!flightLog.length) {
    return null;
  }
  const t0 = flightLog[0].at;
  const states = app.get().flight.timeline;
  let i = 0;
  const rows = flightLog.map(s => {
    while (i + 1 < states.length && states[i + 1].at <= s.at) {
      i++;
    }
    return `${((s.at - t0) / 1000).toFixed(2)},${s.x},${s.y},${s.z},${states[i]?.state ?? ''}`;
  });
  return ['time_s,ax_ms2,ay_ms2,az_ms2,state', ...rows, ''].join('\n');
}
