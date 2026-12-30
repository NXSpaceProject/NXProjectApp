import {readFileSync} from 'fs';
import {join} from 'path';
import {BenchFirmware} from '../src/sim/firmware';

/**
 * staticfire-1.1.out.txt es la salida del StaticFire.ino real (commit 7f6b49b)
 * compilado en PC. El simulador tiene que producir la misma secuencia de mensajes
 * y de cambios del pin 9.
 */
const read = (f: string) =>
  readFileSync(join(__dirname, 'fixtures', f), 'utf8').trim().split('\n');

test('el simulador se comporta como el firmware 1.1 real', () => {
  const want = read('staticfire-1.1.out.txt')
    .map(l => /^\s*\d+ (?:TX {2}(.*)|PIN9 IGNICION (HIGH|LOW))/.exec(l))
    .filter(m => m !== null)
    .map(m => m[1] ?? `PIN ${m[2]}`);

  const fw = new BenchFirmware();
  const got: string[] = [];
  let load = 0;
  fw.load = () => load;
  fw.onTx = s => got.push(s);
  fw.onIgnitionPin = h => got.push(`PIN ${h ? 'HIGH' : 'LOW'}`);
  for (const line of read('staticfire-1.1.in.txt')) {
    const arg = line.slice(2);
    if (line[0] === 'b') {
      fw.setConnected(arg === '1');
    } else if (line[0] === 'c') {
      load = Number(arg);
    } else if (line[0] === 't') {
      fw.tick(Number(arg));
    } else if (line[0] === 'w') {
      fw.rx(arg.replace(/\\n/g, '\n'));
      fw.tick(20);
    }
  }

  const shape = (s: string) => s.replace(/N\+W=[\d.]+/, 'N+W=t');
  expect(got.map(shape)).toEqual(want.map(shape));
  const times = (l: string[]) =>
    l.flatMap(s => /N\+W=([\d.]+)/.exec(s)?.[1] ?? []).map(Number);
  times(got).forEach((t, i) => expect(Math.abs(t - times(want)[i])).toBeLessThan(0.05));
});
