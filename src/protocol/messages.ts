/**
 * Mensajes que llegan de los equipos NX por el puente serie-BLE (BT05 / HM-10).
 *
 * El firmware NO manda terminador: `NX+STATE=5` y `N+W=3.78,150.15` pueden llegar
 * pegados en una misma notificación, o un mensaje puede venir partido en dos.
 * Por eso se tokeniza un flujo continuo en lugar de mirar cada notificación suelta.
 */
export type NXMessage =
  | {type: 'state'; value: number}
  | {type: 'thrust'; time: number; grams: number}
  | {type: 'cell'; grams: number}
  | {type: 'rate'; high: boolean}
  | {type: 'accel'; x: number; y: number; z: number}
  | {type: 'logs'; raw: string}
  | {type: 'unknown'; raw: string};

const PREFIXES = ['NX+STATE=', 'NX+LOGS=', 'NX+RAT=', 'N+W=', 'N+A=', 'C='] as const;
type Prefix = (typeof PREFIXES)[number];

/** `String(float)` en Arduino escribe siempre 2 decimales; `nan`/`inf`/`ovf` si no es un número. */
const F = '(?:-?\\d+\\.\\d{2}|-?nan|-?inf|-?ovf)';

/** Un valor que cumple esto está completo: no hace falta esperar más bytes. */
const COMPLETE: Record<Prefix, RegExp | null> = {
  // 1 puede ser el comienzo de 10; el resto de los estados es de un solo dígito.
  'NX+STATE=': /^(?:10|[02-9])/,
  'NX+RAT=': /^[01]/,
  'N+W=': new RegExp(`^${F},${F}`),
  'N+A=': new RegExp(`^${F},${F},${F}`),
  'C=': new RegExp(`^${F}`),
  'NX+LOGS=': null,
};

const num = (s: string): number => {
  // El equipo escribe "-0.00": sumar 0 evita guardar un −0 que JSON no conserva.
  const n = parseFloat(s) + 0;
  return Number.isFinite(n) ? n : NaN;
};

function build(prefix: Prefix, value: string): NXMessage {
  const parts = value.split(',').map(num);
  switch (prefix) {
    case 'NX+STATE=':
      return /^(?:10|\d)$/.test(value)
        ? {type: 'state', value: Number(value)}
        : {type: 'unknown', raw: prefix + value};
    case 'NX+RAT=':
      return {type: 'rate', high: value === '1'};
    case 'N+W=':
      return {type: 'thrust', time: parts[0], grams: parts[1]};
    case 'N+A=':
      return {type: 'accel', x: parts[0], y: parts[1], z: parts[2]};
    case 'C=':
      return {type: 'cell', grams: parts[0]};
    case 'NX+LOGS=':
      return {type: 'logs', raw: value};
  }
}

/** Posición del primer prefijo conocido; a igual posición gana el más largo. */
function findPrefix(s: string, from = 0): {at: number; prefix: Prefix} | null {
  let best: {at: number; prefix: Prefix} | null = null;
  for (const prefix of PREFIXES) {
    const at = s.indexOf(prefix, from);
    if (at >= 0 && (best === null || at < best.at)) {
      best = {at, prefix};
    }
  }
  return best;
}

export class MessageParser {
  private buf = '';

  /** Hay bytes en espera: conviene llamar a `flush()` tras una pausa corta. */
  get pending(): boolean {
    return this.buf.length > 0;
  }

  reset(): void {
    this.buf = '';
  }

  push(chunk: string): NXMessage[] {
    this.buf += chunk.replace(/[\r\n\0]/g, '');
    const out: NXMessage[] = [];
    for (;;) {
      const head = findPrefix(this.buf);
      if (!head) {
        // Puede ser un prefijo partido. Si crece sin sentido es ruido.
        if (this.buf.length > 64) {
          out.push({type: 'unknown', raw: this.buf});
          this.buf = '';
        }
        return out;
      }
      if (head.at > 0) {
        out.push({type: 'unknown', raw: this.buf.slice(0, head.at)});
        this.buf = this.buf.slice(head.at);
      }
      const body = this.buf.slice(head.prefix.length);
      const whole = COMPLETE[head.prefix]?.exec(body);
      if (whole) {
        out.push(build(head.prefix, whole[0]));
        this.buf = body.slice(whole[0].length);
        continue;
      }
      const next = findPrefix(body);
      if (next) {
        out.push(this.finish(head.prefix, body.slice(0, next.at)));
        this.buf = body.slice(next.at);
        continue;
      }
      return out;
    }
  }

  /** Cierra lo que quedó esperando cuando la línea se calla. */
  flush(): NXMessage[] {
    const s = this.buf;
    this.buf = '';
    if (!s) {
      return [];
    }
    const head = findPrefix(s);
    return head && head.at === 0
      ? [this.finish(head.prefix, s.slice(head.prefix.length))]
      : [{type: 'unknown', raw: s}];
  }

  private finish(prefix: Prefix, value: string): NXMessage {
    if (prefix === 'NX+LOGS=' || prefix === 'NX+STATE=') {
      return build(prefix, value);
    }
    // Un float cortado (`150.1` de `150.15`) no se adivina: se descarta como dato.
    return {type: 'unknown', raw: prefix + value};
  }
}
