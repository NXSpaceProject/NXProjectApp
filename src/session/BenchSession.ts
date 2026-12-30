import {Bench, Cmd, cellIsSafe} from '../protocol/devices';
import {NXMessage} from '../protocol/messages';

/**
 * Qué sabemos del pin de ignición.
 * - `safe`: el equipo informó un estado en el que el pin está apagado.
 * - `live`: el equipo confirmó IGNITION.
 * - `unknown`: se mandó encender y no hay confirmación, o se cortó el enlace.
 *   Para el operador equivale a `live`.
 */
export type Igniter = 'safe' | 'live' | 'unknown';
export type AbortStatus = 'idle' | 'sending' | 'confirmed' | 'unconfirmed';
export type FireBlock = 'offline' | 'notReady' | 'noCell' | 'cellRange' | 'busy';

export interface BenchState {
  /** Último estado informado por el equipo. La app nunca lo inventa. */
  device: number | null;
  cell: {grams: number; at: number} | null;
  rateHigh: boolean | null;
  igniter: Igniter;
  /** Momento en que se mandó el encendido (reloj del teléfono). */
  firedAt: number | null;
  abort: AbortStatus;
  busy: 'sync' | 'tare' | 'reboot' | 'fire' | null;
  responding: boolean;
}

export const initialBench: BenchState = {
  device: null,
  cell: null,
  rateHigh: null,
  igniter: 'safe',
  firedAt: null,
  abort: 'idle',
  busy: null,
  responding: false,
};

const REPLY_MS = 700;
const TRIES = 4;
/** SoftwareSerial es half-duplex: si el Arduino está transmitiendo, pierde lo que recibe. */
const QUIET_MS = 60;
const FIRE_CONFIRM_MS = 2500;
const ABORT_RETRY_MS = 400;
const ABORT_TRIES = 12;
const POLL_MS = 1000;

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export class BenchSession {
  private state: BenchState;
  private waiters: {test: (m: NXMessage) => boolean; done: (m: NXMessage | null) => void}[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  /** Cambia con cada abort: invalida lo que estuviera encolado. */
  private epoch = 0;
  /**
   * El firmware nunca borra el último comando terminado en `\n` y lo re-ejecuta
   * cuando recibe NX+STATE, NX+RRT o NX+SR=. Si ese comando fue NX+SS=3, vuelve a
   * energizar el encendedor. Solo es `true` después de recibir `C=`, que prueba que
   * lo guardado es un NX+CEL inofensivo.
   */
  private neutral = false;
  /** Se mandó encender y el equipo todavía no contestó. */
  private firing = false;
  /** En ese lapso llegó un READY: puede ser viejo, o el 1.2 avisando que rechazó el encendido. */
  private doubt = false;
  private closed = false;
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly write: (data: string) => Promise<void>,
    private readonly emit: (s: BenchState) => void,
    /** Al reconectar se conserva lo que se sabía del encendedor. */
    previous?: BenchState,
  ) {
    this.state = {
      ...initialBench,
      ...(previous && {
        igniter: previous.igniter,
        firedAt: previous.firedAt,
        abort: previous.abort,
        cell: null,
        device: previous.device,
      }),
    };
  }

  get snapshot(): BenchState {
    return this.state;
  }

  private set(patch: Partial<BenchState>): void {
    this.state = {...this.state, ...patch};
    this.emit(this.state);
  }

  // ── Entrada ────────────────────────────────────────────────────────────────

  receive(m: NXMessage): void {
    if (m.type === 'cell') {
      // Un NaN no cuenta como lectura: la celda no está midiendo.
      this.set({cell: Number.isNaN(m.grams) ? null : {grams: m.grams, at: Date.now()}, responding: true});
    } else if (m.type === 'thrust') {
      if (!Number.isNaN(m.grams)) {
        this.set({cell: {grams: m.grams, at: Date.now()}, responding: true});
      }
    } else if (m.type === 'rate') {
      this.set({rateHigh: m.high});
    } else if (m.type === 'state') {
      this.onState(m.value);
    }
    for (const w of [...this.waiters]) {
      if (w.test(m)) {
        w.done(m);
      }
    }
  }

  private onState(device: number): void {
    const patch: Partial<BenchState> = {device, responding: true};
    if (device === Bench.IGNITION || device === Bench.STARTUP) {
      this.firing = false;
      patch.igniter = 'live';
      patch.firedAt = this.state.firedAt ?? Date.now();
    } else if (this.pinIsOff(device)) {
      patch.igniter = 'safe';
      if (device !== Bench.BURNING) {
        patch.firedAt = null;
      }
    } else if (this.state.igniter !== 'safe') {
      // Sin prueba de que se apagó se lo sigue tratando como vivo, y el corte automático sigue corriendo.
      patch.igniter = 'unknown';
      this.doubt = this.doubt || device === Bench.READY;
    }
    if (device === Bench.ABORTED) {
      patch.abort = 'confirmed';
    } else if (patch.igniter === 'safe' && (device === Bench.READY || device === Bench.ENDED)) {
      patch.abort = 'idle';
    }
    this.set(patch);
  }

  /** Estados a los que los dos firmwares solo llegan con el pin de ignición en LOW. */
  private pinIsOff(device: number): boolean {
    switch (device) {
      case Bench.BURNING:
      case Bench.ENDED:
      case Bench.ABORTED:
        return true;
      case Bench.READY:
        return !this.firing;
      case Bench.SD_ERROR:
        // Como respuesta al encendido: la tarjeta falla antes de energizar el pin.
        return this.firing;
      default:
        return false;
    }
  }

  // ── Salida ─────────────────────────────────────────────────────────────────

  private waitFor(test: (m: NXMessage) => boolean, ms: number): Promise<NXMessage | null> {
    return new Promise(resolve => {
      const w = {
        test,
        done: (m: NXMessage | null) => {
          clearTimeout(timer);
          this.waiters = this.waiters.filter(x => x !== w);
          resolve(m);
        },
      };
      const timer = setTimeout(() => w.done(null), ms);
      this.waiters.push(w);
    });
  }

  /** El `\n` inicial descarta restos de un comando cortado; el firmware lo ignora. */
  private send(cmd: string): Promise<void> {
    if (cmd !== Cmd.CELL && cmd !== Cmd.STATE && cmd !== Cmd.GET_RATE) {
      this.neutral = false;
    }
    return this.write(`\n${cmd}\n`);
  }

  private async ask(cmd: string, test: (m: NXMessage) => boolean, ms = REPLY_MS): Promise<NXMessage | null> {
    const reply = this.waitFor(test, ms);
    await this.send(cmd);
    const m = await reply;
    await sleep(QUIET_MS);
    return m;
  }

  /** Lee la celda y, de paso, deja inofensivo el comando guardado en el equipo. */
  private async readCell(epoch: number): Promise<boolean> {
    for (let i = 0; i < TRIES && this.alive(epoch); i++) {
      if (await this.ask(Cmd.CELL, m => m.type === 'cell')) {
        this.neutral = true;
        return true;
      }
    }
    return false;
  }

  /** NX+STATE, NX+RRT y NX+SR= solo salen con el equipo en estado inofensivo. */
  private async guarded(
    cmd: string,
    epoch: number,
    test: (m: NXMessage) => boolean,
  ): Promise<boolean> {
    for (let i = 0; i < TRIES && this.alive(epoch); i++) {
      if (!this.neutral && !(await this.readCell(epoch))) {
        return false;
      }
      if (!this.alive(epoch)) {
        return false;
      }
      if (await this.ask(cmd, test)) {
        return true;
      }
    }
    return false;
  }

  private alive(epoch: number): boolean {
    return !this.closed && epoch === this.epoch;
  }

  private run<T>(job: (epoch: number) => Promise<T>, fallback: T): Promise<T> {
    const epoch = this.epoch;
    const p = this.queue.then(() => (this.alive(epoch) ? job(epoch) : fallback)).catch(() => fallback);
    this.queue = p;
    return p;
  }

  // ── Operaciones ────────────────────────────────────────────────────────────

  /** Primera conversación después de conectar. */
  async start(): Promise<boolean> {
    const ok = await this.run(async epoch => {
      this.set({busy: 'sync'});
      const synced =
        (await this.readCell(epoch)) && (await this.guarded(Cmd.STATE, epoch, m => m.type === 'state'));
      if (synced && this.isQuiet()) {
        await this.guarded(Cmd.GET_RATE, epoch, m => m.type === 'rate');
      }
      this.set({busy: null, responding: synced});
      return synced;
    }, false);
    this.poll = setInterval(() => this.pollCell(), POLL_MS);
    return ok;
  }

  /** Con el encendedor vivo o el motor quemando la línea queda libre para el abort. */
  private isQuiet(): boolean {
    const d = this.state.device;
    return this.state.igniter === 'safe' && d !== Bench.IGNITION && d !== Bench.BURNING;
  }

  private polling = false;
  private pollCell(): void {
    if (this.closed || this.polling || this.state.busy || !this.isQuiet()) {
      return;
    }
    this.polling = true;
    this.run(async epoch => {
      if (this.isQuiet() && !(await this.ask(Cmd.CELL, m => m.type === 'cell'))) {
        if (this.alive(epoch)) {
          this.set({cell: null, responding: false});
        }
      }
    }, undefined).finally(() => {
      this.polling = false;
    });
  }

  tare(): Promise<boolean> {
    return this.run(async epoch => {
      if (!this.isQuiet()) {
        return false;
      }
      this.set({busy: 'tare'});
      await this.send(Cmd.TARE);
      // tare() bloquea al Arduino mientras promedia muestras.
      await sleep(400);
      const ok = await this.readCell(epoch);
      this.set({busy: null});
      return ok;
    }, false);
  }

  setRate(high: boolean): Promise<boolean> {
    return this.run(async epoch => {
      if (!this.isQuiet() || !(await this.readCell(epoch)) || !this.alive(epoch)) {
        return false;
      }
      await this.send(Cmd.setRate(high));
      await sleep(QUIET_MS);
      return this.guarded(Cmd.GET_RATE, epoch, m => m.type === 'rate' && m.high === high);
    }, false);
  }

  reboot(): Promise<boolean> {
    return this.run(async epoch => {
      this.set({busy: 'reboot'});
      const ready = this.waitFor(
        m => m.type === 'state' && [Bench.READY, Bench.ERROR, Bench.SD_ERROR].includes(m.value as 1),
        8000,
      );
      await this.send(Cmd.REBOOT);
      const m = await ready;
      await sleep(QUIET_MS);
      await this.readCell(epoch);
      this.set({busy: null});
      return m?.type === 'state' && m.value === Bench.READY;
    }, false);
  }

  /** Motivo por el que no se puede encender ahora, o null. */
  fireBlock(now = Date.now()): FireBlock | null {
    const {device, cell, busy, igniter} = this.state;
    if (this.closed) {
      return 'offline';
    }
    if (busy) {
      return 'busy';
    }
    if (device !== Bench.READY || igniter !== 'safe') {
      return 'notReady';
    }
    if (!cell || now - cell.at > 3000) {
      return 'noCell';
    }
    return cellIsSafe(cell.grams) ? null : 'cellRange';
  }

  /**
   * Manda el encendido UNA vez. Nunca se reintenta: si no hay confirmación, el
   * encendedor se considera vivo hasta que el equipo diga lo contrario.
   */
  fire(): Promise<FireBlock | null> {
    return this.run<FireBlock | null>(async epoch => {
      const before = this.fireBlock();
      if (before && before !== 'noCell') {
        return before;
      }
      this.set({busy: 'fire', cell: null});
      // Lectura nueva: si la celda no contesta no hay encendido.
      const fresh = await this.readCell(epoch);
      this.set({busy: null});
      if (!this.alive(epoch)) {
        return 'offline';
      }
      const block = fresh ? this.fireBlock() : 'noCell';
      if (block) {
        return block;
      }
      this.firing = true;
      this.doubt = false;
      this.set({igniter: 'unknown', firedAt: Date.now(), abort: 'idle'});
      const reply = this.waitFor(m => m.type === 'state' && m.value !== Bench.READY, FIRE_CONFIRM_MS);
      await this.send(Cmd.FIRE).catch(() => {});
      const m = await reply;
      this.firing = false;
      if (!m && this.doubt && this.alive(epoch)) {
        // Lo que conteste ahora ya es posterior al encendido.
        await this.guarded(Cmd.STATE, epoch, s => s.type === 'state');
        return null;
      }
      if (m?.type === 'state' && m.value === Bench.IGNITION && this.alive(epoch)) {
        // Pisar cuanto antes el NX+SS=3 que quedó guardado en el equipo.
        await sleep(QUIET_MS);
        if (this.alive(epoch) && this.state.device === Bench.IGNITION) {
          await this.readCell(epoch);
        }
      }
      return null;
    }, 'offline');
  }

  /** Sin cola y sin diálogo. Insiste hasta que el equipo confirme ABORTED. */
  async abort(): Promise<boolean> {
    if (this.state.abort === 'sending') {
      return false;
    }
    const epoch = ++this.epoch;
    this.queue = Promise.resolve();
    this.set({abort: 'sending', busy: null});
    for (let i = 0; i < ABORT_TRIES && this.alive(epoch); i++) {
      const reply = this.waitFor(m => m.type === 'state' && m.value === Bench.ABORTED, ABORT_RETRY_MS);
      this.send(Cmd.ABORT).catch(() => {});
      if (await reply) {
        this.run(e => this.readCell(e), false);
        return true;
      }
    }
    this.set({abort: 'unconfirmed'});
    return false;
  }

  /** El enlace se cortó: si el encendedor podía estar vivo, se sigue suponiendo vivo. */
  close(): BenchState {
    this.closed = true;
    this.epoch++;
    if (this.poll) {
      clearInterval(this.poll);
    }
    for (const w of [...this.waiters]) {
      w.done(null);
    }
    const {igniter, abort} = this.state;
    this.set({
      igniter: igniter === 'safe' ? 'safe' : 'unknown',
      abort: abort === 'sending' ? 'unconfirmed' : abort,
      busy: null,
      cell: null,
      responding: false,
    });
    return this.state;
  }
}
