import {Cmd} from '../protocol/devices';
import {NXMessage} from '../protocol/messages';

export interface AccelSample {
  at: number;
  x: number;
  y: number;
  z: number;
}

export interface FlightState {
  device: number | null;
  accel: AccelSample | null;
  /** Últimas muestras para el gráfico. Se reemplaza, no se muta. */
  history: AccelSample[];
  peakG: number;
  /** Estados por los que pasó desde que se conectó. */
  timeline: {state: number; at: number}[];
  /** null = todavía no se preguntó; false = no contestó. */
  answers: boolean | null;
  logs: string | null;
}

export const initialFlight: FlightState = {
  device: null,
  accel: null,
  history: [],
  peakG: 0,
  timeline: [],
  answers: null,
  logs: null,
};

export const G0 = 9.80665;
export const magnitude = (a: {x: number; y: number; z: number}): number =>
  Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);

const HISTORY = 120;

/**
 * La computadora de vuelo solo vacía su buffer cuando coincide exactamente con
 * NX+STATE o NX+LOGS. Cualquier otro byte, incluido un `\n`, la deja sorda hasta
 * reiniciarla. Por eso los comandos van pelados, de a uno y sin reintentos.
 */
export class FlightSession {
  private state: FlightState = initialFlight;
  private waiter: ((m: NXMessage | null) => void) | null = null;
  private closed = false;

  constructor(
    private readonly write: (data: string) => Promise<void>,
    private readonly emit: (s: FlightState) => void,
  ) {}

  get snapshot(): FlightState {
    return this.state;
  }

  private set(patch: Partial<FlightState>): void {
    this.state = {...this.state, ...patch};
    this.emit(this.state);
  }

  receive(m: NXMessage): void {
    if (m.type === 'accel' && !Number.isNaN(m.x + m.y + m.z)) {
      const accel = {at: Date.now(), x: m.x, y: m.y, z: m.z};
      this.set({
        accel,
        history: [...this.state.history.slice(1 - HISTORY), accel],
        peakG: Math.max(this.state.peakG, magnitude(accel) / G0),
      });
    } else if (m.type === 'state') {
      const last = this.state.timeline[this.state.timeline.length - 1];
      this.set({
        device: m.value,
        answers: true,
        timeline:
          last?.state === m.value
            ? this.state.timeline
            : [...this.state.timeline, {state: m.value, at: Date.now()}],
      });
    } else if (m.type === 'logs') {
      this.set({logs: m.raw});
    }
    if (m.type === 'state' || m.type === 'logs') {
      this.waiter?.(m);
    }
  }

  private async ask(cmd: string): Promise<boolean> {
    const reply = new Promise<NXMessage | null>(resolve => {
      const timer = setTimeout(() => this.waiter?.(null), 4000);
      this.waiter = m => {
        clearTimeout(timer);
        this.waiter = null;
        resolve(m);
      };
    });
    await this.write(cmd).catch(() => this.waiter?.(null));
    return (await reply) !== null;
  }

  async start(): Promise<void> {
    const ok = await this.ask(Cmd.STATE);
    if (this.closed) {
      return;
    }
    this.set({answers: ok});
    if (ok) {
      await this.ask(Cmd.LOGS);
    }
  }

  resetPeak(): void {
    this.set({peakG: 0});
  }

  close(): void {
    this.closed = true;
    this.waiter?.(null);
  }
}
