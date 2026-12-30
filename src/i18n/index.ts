import {useCallback} from 'react';
import {useStore} from '../session/store';
import {settingsStore} from '../storage/settings';
import {en} from './en';
import {es} from './es';

export type Key = keyof typeof es;
export type Translate = (key: Key, vars?: Record<string, string | number>) => string;

export function useT(): Translate {
  const lang = useStore(settingsStore, s => s.lang);
  return useCallback(
    (key, vars) => {
      const text = (lang === 'en' ? en : es)[key];
      return vars ? text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : text;
    },
    [lang],
  );
}

/** Fuera de un componente. */
export const translate = (key: Key): string => (settingsStore.get().lang === 'en' ? en : es)[key];

/** Número con el separador decimal del idioma. */
export function useNum(): (n: number, decimals: number) => string {
  const lang = useStore(settingsStore, s => s.lang);
  return useCallback(
    (n, d) => {
      const s = (Object.is(Number(n.toFixed(d)), -0) ? 0 : n).toFixed(d).replace('-', '−');
      return lang === 'en' ? s : s.replace('.', ',');
    },
    [lang],
  );
}
