import React from 'react';
import Renderer, {act, ReactTestRenderer} from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
    getAllKeys: async () => [],
    getMany: async () => ({}),
  },
}));
jest.mock('@react-native-documents/picker', () => ({}));
jest.mock('react-native-share', () => ({__esModule: true, default: {open: jest.fn()}}));
jest.mock('../src/ble/bleLink', () => ({}));

import App from '../App';
import {es} from '../src/i18n/es';
import {CELL_SAFE_MAX} from '../src/protocol/devices';
import {app, connect, disconnect, startCountdown} from '../src/session/controller';
import {runsStore} from '../src/storage/runs';
import {settingsStore, updateSettings} from '../src/storage/settings';
import {goBack, goTab, nav, openSheet} from '../src/ui/nav';
import {C} from '../src/ui/theme';

jest.useFakeTimers();

/** Todo el texto visible, para afirmar sobre lo que lee la persona y no sobre componentes. */
const words = (r: ReactTestRenderer): string => {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (typeof n === 'string') {
      out.push(n);
    } else if (Array.isArray(n)) {
      n.forEach(walk);
    } else if (n && typeof n === 'object') {
      walk((n as {children: unknown}).children);
    }
  };
  walk(r.toJSON());
  return out.join('');
};
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

async function mount(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = Renderer.create(<App />);
  });
  // SafeAreaProvider no dibuja hijos hasta recibir medidas nativas.
  const provider = r.root.findAll(n => typeof n.props.onInsetsChange === 'function')[0];
  await act(async () => {
    provider.props.onInsetsChange({
      nativeEvent: {
        insets: {top: 24, bottom: 24, left: 0, right: 0},
        frame: {x: 0, y: 0, width: 390, height: 800},
      },
    });
  });
  return r;
}

test('recorre un ensayo completo en modo demo sin romper ninguna pantalla', async () => {
  const r = await mount();
  expect(words(r)).toContain(es.connectBench);

  await act(async () => void connect('bench', true));
  await wait(6000);
  expect(words(r)).toContain(es.st_ready);
  expect(app.get().bench.cell!.grams).toBeLessThanOrEqual(CELL_SAFE_MAX);

  await act(async () => openSheet({name: 'arm'}));
  expect(words(r)).toContain(es.chk1);
  await act(async () => void goBack());

  await act(async () => void startCountdown({name: 'Prueba'}));
  expect(words(r)).toContain(es.lv_count);
  // Durante la cuenta o el quemado no queda ninguna pestaña a la vista.
  expect(words(r)).not.toContain(es.tabRocket);
  await wait(7000);
  expect(words(r)).toContain(es.abort);
  await wait(15000);
  expect(words(r)).toContain(es.st_ended);

  const [run] = runsStore.get().runs;
  expect(run.motor.name).toBe('Prueba');
  await act(async () => openSheet({name: 'run', id: run.id}));
  expect(words(r)).toContain(es.m_impulse);
  await act(async () => goTab('runs'));
  expect(words(r)).toContain('Prueba');
  await act(async () => goTab('pad'));
  expect(words(r)).toContain(es.padList);
  await act(async () => openSheet({name: 'settings'}));
  expect(words(r)).toContain(es.countdown);
  await act(async () => openSheet({name: 'console'}));
  expect(words(r)).toContain('NX+SS=3');

  await act(async () => disconnect());
  await act(async () => goTab('rocket'));
  await act(async () => void connect('flight', true));
  await wait(9000);
  expect(words(r)).toContain(es.accel);
  await act(async () => disconnect());
  expect(nav.get().tab).toBe('rocket');
  await act(async () => r.unmount());
}, 60000);

/** Toca lo que un lector de pantalla anunciaría con ese texto. */
const press = (r: ReactTestRenderer, label: string) =>
  act(async () => {
    const hit = r.root.findAll(
      n =>
        typeof n.props.onPress === 'function' &&
        !!n.props.accessibilityRole &&
        (n.props.accessibilityLabel === label ||
          n.findAll(x => typeof x.type === 'string' && x.props.children === label).length > 0),
    );
    expect(hit.length).toBeGreaterThan(0);
    hit[hit.length - 1].props.onPress();
  });
const paints = (r: ReactTestRenderer, color: string): boolean =>
  JSON.stringify(r.toJSON()).includes(`"backgroundColor":"${color}"`);

test('el tema se elige en Ajustes y no cambia el rojo de peligro', async () => {
  goTab('bench');
  const r = await mount();
  await act(async () => openSheet({name: 'settings'}));
  expect(paints(r, C.paper)).toBe(true);

  await press(r, `${es.theme}, ${es.themeLight}`);
  expect(words(r)).toContain(es.themeHint);
  // "Atrás" cierra el panel, no la pantalla de ajustes.
  await act(async () => void goBack());
  expect(words(r)).not.toContain(es.themeHint);
  expect(words(r)).toContain(es.cutoff);

  await press(r, `${es.theme}, ${es.themeLight}`);
  await press(r, es.themeBlue);
  expect(settingsStore.get().theme).toBe('blue');
  expect(nav.get().picker).toBeNull();
  expect(paints(r, C.paper)).toBe(false);
  expect(paints(r, C.navyUp)).toBe(true);

  for (const theme of ['light', 'blue'] as const) {
    await act(async () => updateSettings({theme}));
    await act(async () => void connect('bench', true));
    await wait(6000);
    // Un panel abierto no puede quedar encima del botón de abortar.
    await act(async () => openSheet({name: 'settings'}));
    await press(r, `${es.countdown}, 5 s`);
    await act(async () => void startCountdown({name: theme}));
    expect(nav.get().picker).toBeNull();
    await wait(6500);
    expect(words(r)).toContain(es.abort);
    expect(paints(r, C.red)).toBe(true);
    expect(paints(r, C.paper)).toBe(false);
    await wait(15000);
    await act(async () => disconnect());
  }
  await act(async () => r.unmount());
}, 60000);
