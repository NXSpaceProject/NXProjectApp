import React, {useMemo, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useT} from '../i18n';
import {app, disconnect, setRate, trace, TraceLine} from '../session/controller';
import {useStore} from '../session/store';
import {settingsStore, updateSettings} from '../storage/settings';
import {Check, Group, IconBtn, Row, T, useGround} from '../ui/kit';
import {openPicker, openSheet} from '../ui/nav';
import {Screen} from '../ui/Screen';
import {shareFile} from '../ui/share';
import {GUTTER} from '../ui/theme';
import {version} from '../../package.json';

export function SettingsSheet() {
  const t = useT();
  const s = useStore(settingsStore, x => x);
  const bench = useStore(app, x => x.phase === 'online' && x.kind === 'bench');
  const rateHigh = useStore(app, x => x.bench.rateHigh);
  const connected = useStore(app, x => x.phase !== 'off');
  const demo = useStore(app, x => x.demo);
  const name = useStore(app, x => x.deviceName);
  const [changing, setChanging] = useState(false);
  const seconds = (v: number) => ({value: v, label: v ? `${v} s` : t('never')});
  const langs = [
    {value: 'es' as const, label: 'Español'},
    {value: 'en' as const, label: 'English'},
  ];
  const looks = [
    {value: 'light' as const, label: t('themeLight')},
    {value: 'blue' as const, label: t('themeBlue')},
  ];
  const hz = (high: boolean) => (high ? '80 Hz' : '10 Hz');
  return (
    <Screen sheet title={t('settings')}>
      <Group title={t('ignition')} note={t('cutoffHint')}>
        <Row
          label={t('countdown')}
          value={seconds(s.countdownS).label}
          onPress={() =>
            openPicker({
              title: t('countdown'),
              text: t('countdownHint'),
              value: s.countdownS,
              options: [3, 5, 10, 20].map(seconds),
              onPick: countdownS => updateSettings({countdownS}),
            })
          }
        />
        <Row
          label={t('cutoff')}
          value={seconds(s.cutoffS).label}
          onPress={() =>
            openPicker({
              title: t('cutoff'),
              text: `${t('cutoffHint')} ${t('cutoffFw')}`,
              value: s.cutoffS,
              options: [5, 10, 15, 0].map(seconds),
              onPick: cutoffS => updateSettings({cutoffS}),
            })
          }
        />
      </Group>
      <Group title={t('device')}>
        <Row label={t('module')} value={connected ? (demo ? t('demoTag') : name ?? '…') : t('disconnected')} />
        <Row
          label={t('rate')}
          sub={bench ? undefined : t('rateOff')}
          value={bench && rateHigh !== null ? hz(rateHigh) : '–'}
          disabled={!bench || changing}
          onPress={() =>
            openPicker({
              title: t('rate'),
              value: rateHigh,
              options: [false, true].map(v => ({value: v, label: hz(v)})),
              onPick: v => {
                setChanging(true);
                setRate(v).finally(() => setChanging(false));
              },
            })
          }
        />
        <Row label={t('console')} sub={t('consoleHint')} onPress={() => openSheet({name: 'console'})} />
        {connected ? <Row label={t('disconnect')} alert onPress={disconnect} /> : null}
      </Group>
      <Group title={t('appGroup')}>
        <Row
          label={t('theme')}
          value={looks.find(x => x.value === s.theme)?.label}
          onPress={() =>
            openPicker({
              title: t('theme'),
              text: t('themeHint'),
              value: s.theme,
              options: looks,
              onPick: theme => updateSettings({theme}),
            })
          }
        />
        <Row
          label={t('language')}
          value={langs.find(x => x.value === s.lang)?.label}
          onPress={() =>
            openPicker({title: t('language'), value: s.lang, options: langs, onPick: lang => updateSettings({lang})})
          }
        />
        <Row label={t('version')} value={version} />
      </Group>
    </Screen>
  );
}

const visible = (s: string): string => s.replace(/\n/g, '\\n').replace(/\r/g, '\\r');
/** Hora local con milisegundos. */
const stamp = (at: number): string =>
  new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(11, 23);
/** Lectura periódica de la celda: es la mayor parte del tráfico y casi nunca lo que se busca. */
const isPoll = (l: TraceLine): boolean =>
  l.text.trim() === 'NX+CEL' || /^C=-?[\d.]+$/.test(l.text);

export function ConsoleSheet() {
  const t = useT();
  const lines = useStore(trace, s => s.lines);
  const [hide, setHide] = useState(true);
  const shown = useMemo(() => lines.filter(l => !hide || !isPoll(l)).slice(-200).reverse(), [lines, hide]);
  const text = () => lines.map(l => `${stamp(l.at)} ${l.dir} ${visible(l.text)}`).join('\n');
  return (
    <Screen
      sheet
      title={t('console')}
      right={
        <IconBtn
          name="share"
          label={t('shareLog')}
          onPress={() => shareFile(`nx-consola-${Date.now()}.txt`, text())}
        />
      }>
      <Group>
        <Check ok={hide} label={t('hidePolls')} onPress={() => setHide(!hide)} />
        <View style={styles.log}>
          {shown.length ? (
            shown.map(l => <TraceRow key={l.id} l={l} />)
          ) : (
            <T soft>{t('consoleEmpty')}</T>
          )}
        </View>
      </Group>
    </Screen>
  );
}

function TraceRow({l}: {l: TraceLine}) {
  const g = useGround();
  return (
    <View style={styles.trace}>
      <T style={styles.mono} soft>
        {stamp(l.at)}
      </T>
      <T style={[styles.mono, styles.dir]} color={l.dir === 'tx' ? g.accent : g.ink}>
        {l.dir === 'info' ? '--' : l.dir.toUpperCase()}
      </T>
      <T style={[styles.mono, styles.fill]} selectable>
        {visible(l.text)}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  log: {paddingHorizontal: GUTTER, paddingVertical: 12},
  trace: {flexDirection: 'row', gap: 8, paddingVertical: 2},
  mono: {fontFamily: 'monospace', fontSize: 13, lineHeight: 19},
  dir: {width: 20},
});
