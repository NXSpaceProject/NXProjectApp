import {analyze, Sample, toNewtons} from './metrics';
import type {Run} from '../storage/runs';

const stamp = (ms: number): string => new Date(ms).toISOString();

export function fileBase(run: Run): string {
  const d = new Date(run.startedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const name = run.motor.name.trim().replace(/[^\w.-]+/g, '-') || 'ensayo';
  return `${name}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(
    d.getHours(),
  )}${p(d.getMinutes())}`;
}

export function runToCsv(run: Run): string {
  const head = [
    `# motor: ${run.motor.name || '-'}`,
    `# fecha: ${stamp(run.startedAt)}`,
    `# origen: ${run.source}`,
    `# estado: ${run.status}`,
  ];
  const rows = run.samples.map(s => `${s.t.toFixed(2)},${s.g.toFixed(2)},${toNewtons(s.g).toFixed(4)}`);
  return [...head, 'time_s,thrust_g,thrust_N', ...rows, ''].join('\n');
}

/**
 * Formato RASP (.eng), el que importa OpenRocket. El tiempo arranca en el inicio
 * del quemado y el último punto tiene que ser 0 N.
 */
export function runToEng(run: Run): string | null {
  const m = analyze(run.samples);
  if (!m || m.burnTime <= 0) {
    return null;
  }
  const {name, diameterMm, lengthMm, propellantG, totalG} = run.motor;
  const kg = (g?: number) => ((g ?? 0) / 1000).toFixed(4);
  const id = (name.trim() || m.designation).replace(/\s+/g, '-');
  const pts = run.samples
    .filter(s => s.t > m.burnStart && s.t < m.burnEnd && s.g > 0)
    .map(s => ({t: s.t - m.burnStart, n: toNewtons(s.g)}));
  const lines: string[] = [];
  let prev = 0;
  for (const p of pts) {
    const t = Number(p.t.toFixed(3));
    if (t > prev) {
      lines.push(`   ${t.toFixed(3)} ${p.n.toFixed(3)}`);
      prev = t;
    }
  }
  lines.push(`   ${Math.max(m.burnTime, prev + 0.001).toFixed(3)} 0.0`);
  return [
    `; NX Project - ${stamp(run.startedAt)}`,
    `${id} ${diameterMm ?? 0} ${lengthMm ?? 0} P ${kg(propellantG)} ${kg(totalG)} NX`,
    ...lines,
    ';',
    '',
  ].join('\n');
}

/**
 * Lee el CSV que graba el firmware en la SD (`Time,Thrust,` + fila `0,IGNITION,`),
 * el que exporta esta app, y variantes con `;` y coma decimal.
 * Sin unidad en el encabezado se asumen gramos, que es lo que graba el firmware.
 */
export function parseCsv(text: string): Sample[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter(l => l.trim() && !l.startsWith('#'));
  if (!lines.length) {
    return [];
  }
  const sep = [';', '\t', ','].find(s => lines[0].includes(s)) ?? ',';
  const cell = (s: string | undefined): number => {
    const v = (s ?? '').trim();
    return v === '' ? NaN : Number(sep === ',' ? v : v.replace(',', '.'));
  };
  const head = lines[0].split(sep).map(h => h.trim().toLowerCase());
  const hasHead = head.some(h => /[a-z]/.test(h));
  const ti = hasHead ? Math.max(0, head.findIndex(h => /time|tiempo|^t\b/.test(h))) : 0;
  let gi = hasHead ? head.findIndex((h, i) => i !== ti && /thrust|empuje|force|fuerza|peso|cell/.test(h)) : 1;
  if (gi < 0) {
    gi = ti === 0 ? 1 : 0;
  }
  const unit = hasHead ? head[gi] : '';
  const factor = /(\(|\[|_|\s)n(\)|\]|$)|newton/.test(unit) ? 1000 / 9.80665 : /kg/.test(unit) ? 1000 : 1;
  const timeFactor = hasHead && /ms\b|_ms|milis/.test(head[ti]) ? 0.001 : 1;

  return lines
    .slice(hasHead ? 1 : 0)
    .map(l => l.split(sep))
    .map(c => ({t: cell(c[ti]) * timeFactor, g: cell(c[gi]) * factor}))
    .filter(s => Number.isFinite(s.t) && Number.isFinite(s.g))
    .sort((a, b) => a.t - b.t);
}
