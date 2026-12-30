import {Bench} from '../src/protocol/devices';
import {MessageParser, NXMessage} from '../src/protocol/messages';
import {BenchSession, BenchState} from '../src/session/BenchSession';
import {FlightSession} from '../src/session/FlightSession';
import {BenchFirmware, FlightFirmware, SimDevice} from '../src/sim/firmware';

jest.useFakeTimers();

/** Avanza el reloj de JS y el del equipo a la par. */
async function run(dev: SimDevice, ms: number) {
  for (let t = 0; t < ms; t += 10) {
    dev.tick(10);
    await jest.advanceTimersByTimeAsync(10);
  }
}

function wire(
  dev: SimDevice,
  receive: (m: NXMessage) => void,
  drop: (s: string) => boolean = () => false,
) {
  const parser = new MessageParser();
  const sent: string[] = [];
  let idle: ReturnType<typeof setTimeout> | undefined;
  dev.onTx = s => {
    parser.push(s).forEach(receive);
    clearTimeout(idle);
    if (parser.pending) {
      idle = setTimeout(() => parser.flush().forEach(receive), 120);
    }
  };
  dev.setConnected(true);
  return {
    sent,
    write: async (s: string) => {
      sent.push(s);
      if (!drop(s)) {
        dev.rx(s);
      }
    },
  };
}

interface BenchOptions {
  load?: () => number;
  drop?: (s: string) => boolean;
  dev?: BenchFirmware;
  prev?: BenchState;
}

function bench(opts: BenchOptions = {}) {
  const dev = opts.dev ?? new BenchFirmware();
  if (opts.load) {
    dev.load = opts.load;
  }
  const pins: boolean[] = [];
  dev.onIgnitionPin = h => pins.push(h);
  const ref: {session?: BenchSession} = {};
  const w = wire(dev, m => ref.session?.receive(m), opts.drop);
  const session = new BenchSession(w.write, () => {}, opts.prev);
  ref.session = session;
  return {dev, pins, session, sent: w.sent};
}

async function finish<T>(dev: SimDevice, p: Promise<T>, max = 10000): Promise<T> {
  let result: {value: T} | null = null;
  p.then(value => {
    result = {value};
  });
  for (let t = 0; t < max && !result; t += 10) {
    await run(dev, 10);
  }
  if (!result) {
    throw new Error('no terminó');
  }
  return (result as {value: T}).value;
}

async function burn(b: ReturnType<typeof bench>, setLoad: (g: number) => void) {
  await finish(b.dev, b.session.fire());
  await run(b.dev, 1500);
  setLoad(180);
  await run(b.dev, 1500);
  setLoad(0);
  await run(b.dev, 2000);
}

test('conecta, lee estado y velocidad sin tocar el pin', async () => {
  const b = bench();
  expect(await finish(b.dev, b.session.start())).toBe(true);
  expect(b.session.snapshot).toMatchObject({
    device: Bench.READY,
    rateHigh: true,
    igniter: 'safe',
  });
  expect(b.pins).toEqual([]);
});

test('REGRESIÓN: reconectar después de un ensayo no vuelve a encender', async () => {
  let g = 0;
  const b = bench({load: () => g});
  await finish(b.dev, b.session.start());
  await burn(b, v => (g = v));
  expect(b.session.snapshot.device).toBe(Bench.ENDED);
  expect(b.pins).toEqual([true, false]);

  const prev = b.session.close();
  b.dev.setConnected(false);
  const again = bench({dev: b.dev, prev, load: () => g});
  await finish(b.dev, again.session.start());
  await finish(b.dev, again.session.setRate(false));
  await run(b.dev, 3000);
  expect(again.session.snapshot).toMatchObject({
    device: Bench.ENDED,
    igniter: 'safe',
    rateHigh: false,
  });
  expect(again.pins).toEqual([]);
});

describe('equipo que quedó con NX+SS=3 guardado', () => {
  const leftover = () => {
    const dev = new BenchFirmware();
    dev.setConnected(true);
    dev.rx('NX+SS=3\n');
    dev.tick(50);
    dev.load = () => 200;
    dev.tick(500);
    dev.load = () => 0;
    dev.tick(3000);
    return dev;
  };

  test('control: el NX+STATE de la app vieja sí enciende', () => {
    const dev = leftover();
    const pins: boolean[] = [];
    dev.onIgnitionPin = h => pins.push(h);
    dev.rx('NX+STATE');
    dev.tick(50);
    expect(pins).toEqual([true]);
  });

  test('la conexión nueva no', async () => {
    const b = bench({dev: leftover(), load: () => 0});
    await finish(b.dev, b.session.start());
    await run(b.dev, 2000);
    expect(b.pins).toEqual([]);
  });
});

test('sin respuesta de la celda no se manda NX+STATE ni se enciende', async () => {
  const b = bench({drop: () => true});
  expect(await finish(b.dev, b.session.start())).toBe(false);
  expect(b.sent.every(s => s === '\nNX+CEL\n')).toBe(true);
  expect(await finish(b.dev, b.session.fire())).toBe('notReady');
  expect(b.pins).toEqual([]);
});

test('la celda deja de contestar justo antes del encendido', async () => {
  let dead = false;
  const b = bench({drop: () => dead});
  await finish(b.dev, b.session.start());
  dead = true;
  expect(await finish(b.dev, b.session.fire())).toBe('noCell');
  expect(b.sent.some(s => s.includes('SS=3'))).toBe(false);
});

test.each([20, 10, 6, -51])(
  'offset de %s g bloquea el encendido; con tara se habilita',
  async offset => {
    const b = bench({load: () => offset});
    await finish(b.dev, b.session.start());
    expect(await finish(b.dev, b.session.fire())).toBe('cellRange');
    expect(b.pins).toEqual([]);
    expect(await finish(b.dev, b.session.tare())).toBe(true);
    expect(await finish(b.dev, b.session.fire())).toBeNull();
    expect(b.pins).toEqual([true]);
  },
);

test('el encendido se manda una sola vez aunque no haya confirmación', async () => {
  const b = bench({drop: s => s.includes('SS=3')});
  await finish(b.dev, b.session.start());
  expect(await finish(b.dev, b.session.fire())).toBeNull();
  expect(b.sent.filter(s => s.includes('SS=3'))).toHaveLength(1);
  expect(b.session.snapshot.igniter).toBe('unknown');
});

describe('solo se da por apagado con prueba', () => {
  const state = (value: number): NXMessage => ({type: 'state', value});

  test('un READY viejo pisa la confirmación: se vuelve a preguntar, sin reencender', async () => {
    const b = bench();
    await finish(b.dev, b.session.start());
    // Se pierde el NX+STATE=4 y en su lugar llega un READY atrasado.
    const tx = b.dev.onTx;
    b.dev.onTx = s => {
      b.dev.onTx = tx;
      tx(s);
      b.dev.onTx = x => {
        b.dev.onTx = tx;
        tx(x === 'NX+STATE=4' ? 'NX+STATE=1' : x);
      };
    };
    const firing = b.session.fire();
    await run(b.dev, 1500);
    expect(b.dev.pin).toBe(true);
    expect(b.session.snapshot.device).toBe(Bench.READY);
    expect(b.session.snapshot.igniter).toBe('unknown');
    expect(b.session.snapshot.firedAt).not.toBeNull();
    await finish(b.dev, firing);
    expect(b.session.snapshot).toMatchObject({device: Bench.IGNITION, igniter: 'live'});
    expect(b.pins).toEqual([true]);
    expect(b.sent.filter(s => s.includes('SS=3'))).toHaveLength(1);
  });

  test('el 1.2 rechaza el encendido contestando READY: vuelve a estar listo', async () => {
    const ref: {b?: ReturnType<typeof bench>} = {};
    const b = bench({
      drop: s => {
        if (!s.includes('SS=3')) {
          return false;
        }
        setTimeout(() => ref.b?.dev.onTx('NX+STATE=1'), 20);
        return true;
      },
    });
    ref.b = b;
    await finish(b.dev, b.session.start());
    expect(await finish(b.dev, b.session.fire())).toBeNull();
    expect(b.session.snapshot).toMatchObject({device: Bench.READY, igniter: 'safe', firedAt: null});
    expect(b.pins).toEqual([]);
  });

  test.each([Bench.CHECKING, Bench.CHECK_ENGINE, Bench.SHUTDOWN, Bench.ERROR, Bench.SD_ERROR])(
    'estado %s con el encendedor vivo: sigue como peligroso y el corte sigue contando',
    async value => {
      const b = bench();
      await finish(b.dev, b.session.start());
      await finish(b.dev, b.session.fire());
      const {firedAt} = b.session.snapshot;
      b.session.receive(state(value));
      expect(b.session.snapshot).toMatchObject({igniter: 'unknown', firedAt});
      expect(await finish(b.dev, b.session.abort())).toBe(true);
      expect(b.session.snapshot.igniter).toBe('safe');
    },
  );

  test('falla de tarjeta como respuesta al encendido: el pin nunca se encendió', async () => {
    const b = bench({drop: s => s.includes('SS=3')});
    await finish(b.dev, b.session.start());
    const firing = b.session.fire();
    await run(b.dev, 300);
    b.session.receive(state(Bench.SD_ERROR));
    await finish(b.dev, firing);
    expect(b.session.snapshot).toMatchObject({device: Bench.SD_ERROR, igniter: 'safe'});
  });
});

test('abort insiste hasta que el equipo confirma', async () => {
  let lost = 3;
  const b = bench({drop: s => s.includes('SS=7') && lost-- > 0});
  await finish(b.dev, b.session.start());
  await finish(b.dev, b.session.fire());
  expect(b.dev.pin).toBe(true);
  expect(await finish(b.dev, b.session.abort())).toBe(true);
  expect(b.dev.pin).toBe(false);
  expect(b.session.snapshot).toMatchObject({
    device: Bench.ABORTED,
    abort: 'confirmed',
    igniter: 'safe',
  });
});

test('abort pasa por delante de lo que esté en curso', async () => {
  const b = bench();
  await finish(b.dev, b.session.start());
  const firing = b.session.fire();
  await run(b.dev, 150);
  await finish(b.dev, b.session.abort());
  await finish(b.dev, firing);
  await run(b.dev, 3000);
  expect(b.dev.pin).toBe(false);
  expect(b.sent.filter(s => s.includes('SS=')).pop()).toBe('\nNX+SS=7\n');
});

test('enlace caído con el encendedor vivo: sigue figurando como peligroso', async () => {
  const b = bench();
  await finish(b.dev, b.session.start());
  await finish(b.dev, b.session.fire());
  expect(b.session.snapshot.igniter).toBe('live');
  expect(b.session.close()).toMatchObject({igniter: 'unknown'});
});

test('no se puede encender desde ENDED sin reiniciar', async () => {
  let g = 0;
  const b = bench({load: () => g});
  await finish(b.dev, b.session.start());
  await burn(b, v => (g = v));
  expect(await finish(b.dev, b.session.fire())).toBe('notReady');
  expect(await finish(b.dev, b.session.reboot())).toBe(true);
  expect(b.session.snapshot.device).toBe(Bench.READY);
  expect(b.pins).toEqual([true, false]);
});

test('durante el quemado la app no ocupa la línea', async () => {
  let g = 0;
  const b = bench({load: () => g});
  await finish(b.dev, b.session.start());
  await finish(b.dev, b.session.fire());
  g = 150;
  await run(b.dev, 200);
  const n = b.sent.length;
  await run(b.dev, 4000);
  expect(b.sent.length).toBe(n);
});

test('computadora de vuelo: nunca recibe un salto de línea', async () => {
  const dev = new FlightFirmware();
  const ref: {session?: FlightSession} = {};
  const w = wire(dev, m => ref.session?.receive(m));
  const s = new FlightSession(w.write, () => {});
  ref.session = s;
  await finish(dev, s.start());
  await run(dev, 2500);
  expect(w.sent).toEqual(['NX+STATE', 'NX+LOGS']);
  expect(dev.command).toBe('');
  expect(s.snapshot).toMatchObject({device: 1, answers: true, logs: ''});
  expect(s.snapshot.history.length).toBeGreaterThanOrEqual(2);
});
