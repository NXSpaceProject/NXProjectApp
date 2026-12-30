import {createStore} from '../session/store';

export type Tab = 'bench' | 'runs' | 'pad' | 'rocket';
export type Sheet = {name: 'arm' | 'settings' | 'console'} | {name: 'run'; id: string};
type Value = string | number | boolean;
export interface PickerSpec {
  title: string;
  text?: string;
  value: Value | null;
  options: {value: Value; label: string}[];
  onPick: (v: never) => void;
}

export const nav = createStore<{tab: Tab; sheets: Sheet[]; picker: PickerSpec | null}>({
  tab: 'bench',
  sheets: [],
  picker: null,
});

export const goTab = (tab: Tab): void => nav.set({tab, sheets: [], picker: null});
export const openSheet = (s: Sheet): void => nav.set({sheets: [...nav.get().sheets, s], picker: null});
export const closeSheet = (): void => nav.set({sheets: nav.get().sheets.slice(0, -1), picker: null});

/** Panel para elegir un valor de una lista corta. */
export function openPicker<V extends Value>(p: {
  title: string;
  text?: string;
  value: V | null;
  options: {value: V; label: string}[];
  onPick: (v: V) => void;
}): void {
  nav.set({picker: p as unknown as PickerSpec});
}
export const closePicker = (): void => nav.set({picker: null});

/** Botón atrás de Android. Devuelve false cuando ya no hay adónde volver. */
export function goBack(): boolean {
  const {tab, sheets, picker} = nav.get();
  if (picker) {
    closePicker();
    return true;
  }
  if (sheets.length) {
    closeSheet();
    return true;
  }
  if (tab !== 'bench') {
    goTab('bench');
    return true;
  }
  return false;
}
