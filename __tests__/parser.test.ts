import {MessageParser, NXMessage} from '../src/protocol/messages';

const parse = (...chunks: string[]): NXMessage[] => {
  const p = new MessageParser();
  return [...chunks.flatMap(c => p.push(c)), ...p.flush()];
};

test('mensajes pegados: el caso que dejaba "Estado:" vacío en el video del 10/09/2021', () => {
  expect(parse('NX+STATE=5N+W=3.78,150.15')).toEqual([
    {type: 'state', value: 5},
    {type: 'thrust', time: 3.78, grams: 150.15},
  ]);
});

test('mensaje partido en cualquier byte da lo mismo', () => {
  const s =
    'NX+STATE=4C=-16.18NX+STATE=5N+W=12.34,-1234.56N+A=-12.34,-12.34,-12.34NX+RAT=1NX+STATE=6';
  const whole = parse(s);
  expect(whole).toHaveLength(7);
  for (let i = 1; i < s.length; i++) {
    expect(parse(s.slice(0, i), s.slice(i))).toEqual(whole);
  }
  expect(parse(...s)).toEqual(whole);
});

test('estado 10 no se confunde con 1', () => {
  const p = new MessageParser();
  expect(p.push('NX+STATE=1')).toEqual([]);
  expect(p.pending).toBe(true);
  expect(p.push('0')).toEqual([{type: 'state', value: 10}]);
  p.push('NX+STATE=1');
  expect(p.flush()).toEqual([{type: 'state', value: 1}]);
});

test('un float cortado no se toma como dato', () => {
  expect(parse('C=150.1')).toEqual([{type: 'unknown', raw: 'C=150.1'}]);
  expect(parse('N+W=1.00,15NX+STATE=6')).toEqual([
    {type: 'unknown', raw: 'N+W=1.00,15'},
    {type: 'state', value: 6},
  ]);
});

test('ruido y celda sin lectura', () => {
  expect(parse('xx?C=nan')).toEqual([
    {type: 'unknown', raw: 'xx?'},
    {type: 'cell', grams: NaN},
  ]);
  expect(parse('NX+LOGS=')).toEqual([{type: 'logs', raw: ''}]);
});

test('un "-0.00" del equipo se guarda como cero', () => {
  expect(parse('C=-0.00')).toEqual([{type: 'cell', grams: 0}]);
});

test('un estado que no existe no se toma como estado', () => {
  const p = new MessageParser();
  expect([...p.push('NX+STATE=12'), ...p.flush()].some(m => m.type === 'state')).toBe(false);
});
