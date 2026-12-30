export const G0 = 9.80665;

/** `t` en segundos desde la orden de encendido, `g` en gramos-fuerza. */
export interface Sample {
  t: number;
  g: number;
}

export interface Metrics {
  peakN: number;
  peakAt: number;
  /** Ventana de quemado: del primer al último cruce del 10 % del empuje máximo. */
  burnStart: number;
  burnEnd: number;
  burnTime: number;
  /** Impulso de toda la curva, N·s. */
  impulse: number;
  averageN: number;
  motorClass: string;
  /** Clase + empuje medio, p. ej. H122. */
  designation: string;
  samplesInBurn: number;
  /** Con tan pocos puntos el impulso y la clase son orientativos. */
  approximate: boolean;
}

export const toNewtons = (grams: number): number => (grams / 1000) * G0;

const CLASSES: [string, number][] = [
  ['1/4A', 0.625],
  ['1/2A', 1.25],
  ...'ABCDEFGHIJKLMNO'.split('').map((c, i): [string, number] => [c, 2.5 * 2 ** i]),
];

export function motorClass(impulse: number): string {
  return CLASSES.find(([, max]) => impulse <= max)?.[0] ?? 'P+';
}

const lerp = (a: Sample, b: Sample, t: number): number =>
  b.t === a.t ? b.g : a.g + ((b.g - a.g) * (t - a.t)) / (b.t - a.t);

/** Área bajo la curva entre dos tiempos, sin contar empuje negativo. */
function area(s: Sample[], from: number, to: number): number {
  let sum = 0;
  for (let i = 1; i < s.length; i++) {
    const t0 = Math.max(s[i - 1].t, from);
    const t1 = Math.min(s[i].t, to);
    if (t1 > t0) {
      const f0 = Math.max(0, lerp(s[i - 1], s[i], t0));
      const f1 = Math.max(0, lerp(s[i - 1], s[i], t1));
      sum += ((f0 + f1) / 2) * (t1 - t0);
    }
  }
  return toNewtons(sum);
}

export const APPROX_BELOW = 10;

export function analyze(samples: Sample[]): Metrics | null {
  if (samples.length < 2) {
    return null;
  }
  const peak = samples.reduce((a, b) => (b.g > a.g ? b : a));
  if (peak.g <= 0) {
    return null;
  }
  const limit = peak.g * 0.1;
  const first = samples.findIndex(s => s.g >= limit);
  let last = samples.length - 1;
  while (samples[last].g < limit) {
    last--;
  }
  const cross = (below: Sample, above: Sample): number =>
    below.t + ((above.t - below.t) * (limit - below.g)) / (above.g - below.g);
  const burnStart = first > 0 ? cross(samples[first - 1], samples[first]) : samples[0].t;
  const burnEnd =
    last < samples.length - 1 ? cross(samples[last + 1], samples[last]) : samples[last].t;
  const burnTime = burnEnd - burnStart;
  const impulse = area(samples, samples[0].t, samples[samples.length - 1].t);
  const averageN = burnTime > 0 ? area(samples, burnStart, burnEnd) / burnTime : toNewtons(peak.g);
  const cls = motorClass(impulse);
  const samplesInBurn = last - first + 1;
  return {
    peakN: toNewtons(peak.g),
    peakAt: peak.t,
    burnStart,
    burnEnd,
    burnTime,
    impulse,
    averageN,
    motorClass: cls,
    designation: `${cls}${Math.round(averageN)}`,
    samplesInBurn,
    approximate: samplesInBurn < APPROX_BELOW,
  };
}

/** Impulso específico en segundos, a partir de la masa de propelente. */
export const specificImpulse = (impulse: number, propellantGrams: number): number =>
  impulse / ((propellantGrams / 1000) * G0);

/** Marcas "redondas" para un eje. */
export function ticks(min: number, max: number, count: number): number[] {
  const span = max - min;
  if (!(span > 0)) {
    return [min];
  }
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw * 0.999) ?? 10 * mag;
  const out: number[] = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-6; k++) {
    out.push(Number((k * step).toPrecision(12)));
  }
  return out;
}
