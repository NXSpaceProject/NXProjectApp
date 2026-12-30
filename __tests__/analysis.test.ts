import {xRange} from '../src/ui/Plot';
import {fileBase, parseCsv, runToCsv, runToEng} from '../src/analysis/files';
import {analyze, G0, motorClass, specificImpulse, ticks} from '../src/analysis/metrics';
import type {Run} from '../src/storage/runs';

jest.mock('@react-native-async-storage/async-storage', () => ({__esModule: true, default: {}}));

const run = (samples: {t: number; g: number}[]): Run => ({
  id: 'x',
  source: 'ble',
  startedAt: Date.UTC(2021, 8, 10, 15),
  status: 'complete',
  samples,
  motor: {name: 'NX 05', propellantG: 45, totalG: 210, diameterMm: 34, lengthMm: 90},
});

const N = 1000 / G0; // gramos por newton

test('pulso rectangular: impulso = F·t', () => {
  const s = Array.from({length: 21}, (_, i) => ({t: 1 + i * 0.1, g: 50 * N}));
  const m = analyze(s)!;
  expect(m.impulse).toBeCloseTo(100, 6);
  expect(m.burnTime).toBeCloseTo(2, 6);
  expect(m.averageN).toBeCloseTo(50, 6);
  expect(m.designation).toBe('G50');
  expect(m.approximate).toBe(false);
});

test('triángulo: la ventana de quemado se corta al 10 % del pico', () => {
  const m = analyze([
    {t: 0, g: 0},
    {t: 1, g: 100 * N},
    {t: 2, g: 0},
  ])!;
  expect(m.impulse).toBeCloseTo(100, 6);
  expect(m.burnStart).toBeCloseTo(0.1, 6);
  expect(m.burnEnd).toBeCloseTo(1.9, 6);
  expect(m.averageN).toBeCloseTo(99 / 1.8, 6);
  expect(m.approximate).toBe(true);
});

test('el empuje negativo no resta impulso, y sin empuje no hay resultado', () => {
  const m = analyze([
    {t: 0, g: 10 * N},
    {t: 1, g: 10 * N},
    {t: 1.0001, g: -50},
    {t: 9, g: -50},
  ])!;
  expect(m.impulse).toBeCloseTo(10, 1);
  expect(analyze([{t: 0, g: -1}, {t: 1, g: -2}])).toBeNull();
  expect(analyze([{t: 0, g: 5}])).toBeNull();
});

test('límites de clase: H termina en 320 N·s', () => {
  expect([2.5, 2.51, 5, 160, 160.1, 320, 320.1].map(motorClass)).toEqual(['A', 'B', 'B', 'G', 'H', 'H', 'I']);
  expect(motorClass(0.5)).toBe('1/4A');
  // Motor de NX-Alpha.pdf: H120, 261 N·s con 137 g de propelente.
  expect(motorClass(261)).toBe('H');
  expect(specificImpulse(261, 137)).toBeCloseTo(194.3, 1);
});

test('CSV de la SD del firmware', () => {
  expect(parseCsv('Time,Thrust,\n0,IGNITION,\n3.77,45.20\n3.82,165.55\n3.87,-16.18\n')).toEqual([
    {t: 3.77, g: 45.2},
    {t: 3.82, g: 165.55},
    {t: 3.87, g: -16.18},
  ]);
});

test('CSV: ida y vuelta, coma decimal, newtons y milisegundos', () => {
  const s = [{t: 0, g: 1}, {t: 0.5, g: 1500.25}, {t: 1, g: 2}];
  expect(parseCsv(runToCsv(run(s)))).toEqual(s);
  expect(parseCsv('Tiempo;Empuje (N)\r\n0,5;9,80665\r\n')[0].g).toBeCloseTo(1000, 6);
  expect(parseCsv('time_ms,thrust_g\n1500,20')).toEqual([{t: 1.5, g: 20}]);
  expect(parseCsv('0,10\n1,20')).toHaveLength(2);
  expect(parseCsv('')).toEqual([]);
  expect(parseCsv('hola\nmundo')).toEqual([]);
});

test('.eng válido para OpenRocket: tiempos crecientes y último punto en 0 N', () => {
  const eng = runToEng(run([{t: 3, g: 0}, {t: 3.5, g: 900}, {t: 4, g: 1000}, {t: 4.5, g: 800}, {t: 5, g: 0}]))!;
  const lines = eng.trim().split('\n').filter(l => !l.startsWith(';'));
  expect(lines[0]).toBe('NX-05 34 90 P 0.0450 0.2100 NX');
  const pts = lines.slice(1).map(l => l.trim().split(' ').map(Number));
  pts.slice(1).forEach((p, i) => expect(p[0]).toBeGreaterThan(pts[i][0]));
  expect(pts[0][0]).toBeGreaterThan(0);
  expect(pts[pts.length - 1][1]).toBe(0);
});

test('nombre de archivo sin caracteres raros y marcas de eje redondas', () => {
  const r = run([]);
  r.motor = {name: 'NX/05 ñ'};
  expect(fileBase(r)).toMatch(/^NX-05-+\d{8}-\d{4}$/);
  expect(ticks(0, 18.2, 4)).toEqual([0, 5, 10, 15]);
  expect(ticks(-16, 165, 4)).toEqual([0, 50, 100, 150]);
});

test('una curva larguísima no revienta el gráfico', () => {
  const pts = Array.from({length: 300000}, (_, i) => ({x: i, y: i % 100}));
  expect(xRange([{pts, color: ''}])).toEqual({x0: 0, x1: 299999});
  expect(xRange([])).toEqual({x0: 0, x1: 1});
});
