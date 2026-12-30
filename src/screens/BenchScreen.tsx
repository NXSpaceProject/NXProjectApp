import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {Key, useNum, useT} from '../i18n';
import {Bench, cellIsSafe} from '../protocol/devices';
import {BenchState} from '../session/BenchSession';
import {app, reboot, tare} from '../session/controller';
import {useStore} from '../session/store';
import {runsStore} from '../storage/runs';
import {CellScale} from '../ui/CellScale';
import {ConnectActions, ConnectBody, ConnectState} from '../ui/Connect';
import {Icon} from '../ui/Icon';
import {Btn, Check, Digits, Group, T, useGround} from '../ui/kit';
import {LastRun} from '../ui/LastRun';
import {openSheet} from '../ui/nav';
import {Screen} from '../ui/Screen';
import {GUTTER} from '../ui/theme';

function describe(b: BenchState): {title: Key; text: Key; n?: number} {
  if (b.busy === 'reboot' || b.device === Bench.CHECKING) {
    return {title: 'st_checking', text: 'sd_checking'};
  }
  if (!b.responding && !b.busy) {
    return {title: 'st_silent', text: 'sd_silent'};
  }
  switch (b.device) {
    case null:
      return {title: 'st_reading', text: 'identifyingHint'};
    case Bench.READY:
      return {title: 'st_ready', text: 'sd_ready'};
    case Bench.ENDED:
      return {title: 'st_ended', text: 'sd_ended'};
    case Bench.ABORTED:
      return {title: 'st_aborted', text: 'sd_aborted'};
    case Bench.ERROR:
      return {title: 'st_error', text: 'sd_error'};
    case Bench.SD_ERROR:
      return {title: 'st_sd', text: 'sd_sd'};
    default:
      return {title: 'st_other', text: 'sd_ended', n: b.device};
  }
}

export function BenchScreen() {
  const t = useT();
  const online = useStore(app, s => s.phase === 'online' && s.kind === 'bench');
  return (
    <Screen
      title={t('benchIntro')}
      state={online ? <BenchStatus /> : <ConnectState kind="bench" />}
      footer={online ? <BenchActions /> : <ConnectActions kind="bench" />}>
      {online ? <BenchPanel /> : <ConnectBody kind="bench" />}
    </Screen>
  );
}

function BenchStatus() {
  const t = useT();
  const g = useGround();
  const b = useStore(app, s => s.bench);
  const block = useStore(app, s => s.fireBlock);
  const d = describe(b);
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      <View style={styles.headline}>
        <T v="state" adjustsFontSizeToFit numberOfLines={1} style={styles.fill}>
          {t(d.title, {n: d.n ?? ''})}
        </T>
        <DeviceTag />
      </View>
      <T soft>{t(d.text)}</T>
      {block ? (
        <T v="strong" color={g.accent}>
          {t(`block_${block}`)}
        </T>
      ) : null}
    </View>
  );
}

/** Qué módulo está conectado, o que es el simulado. */
export function DeviceTag() {
  const t = useT();
  const g = useGround();
  const demo = useStore(app, s => s.demo);
  const name = useStore(app, s => s.deviceName);
  return (
    <View style={styles.tag}>
      {demo ? null : <Icon name="bluetooth" color={g.soft} size={17} />}
      <T v="label">{demo ? t('demoTag') : name}</T>
    </View>
  );
}

function BenchPanel() {
  const t = useT();
  const num = useNum();
  const b = useStore(app, s => s.bench);
  const resultId = useStore(app, s => s.resultId);
  const run = useStore(runsStore, s => (resultId ? s.runs.find(r => r.id === resultId) : s.runs[0]));
  const ended = b.device === Bench.ENDED;
  const grams = b.cell?.grams ?? null;
  const cellOk = grams !== null && cellIsSafe(grams);
  const [taring, setTaring] = useState(false);
  const doTare = () => {
    setTaring(true);
    tare().finally(() => setTaring(false));
  };
  return (
    <>
      {ended && resultId && run ? <LastRun run={run} tall /> : null}

      <Group title={t('cell')}>
        <View style={styles.cell}>
          <View style={styles.cellHead}>
            {grams === null ? (
              <T v="head" soft style={styles.fill}>
                {b.busy ? '…' : t('cellNoReading')}
              </T>
            ) : (
              <Digits value={num(grams, 1)} size={58} unit="g" style={styles.fill} />
            )}
            <Btn kind="line" label={t('tare')} busy={taring} disabled={!b.responding} onPress={doTare} />
          </View>
          <CellScale grams={grams} />
        </View>
      </Group>

      {ended ? null : (
        <Group title={t('toFire')}>
          <Check ok={b.responding} label={t('lockLink')} detail={t(b.responding ? 'ok' : 'no')} />
          <Check
            ok={b.device === Bench.READY}
            label={t('lockReady')}
            detail={t(b.device === Bench.READY ? 'ok' : 'no')}
          />
          <Check
            ok={cellOk}
            label={t('lockCell')}
            detail={cellOk ? t('ok') : grams === null ? t('no') : t('cellHigh')}
          />
        </Group>
      )}

      {!ended && run ? <LastRun run={run} /> : null}
    </>
  );
}

function BenchActions() {
  const t = useT();
  const device = useStore(app, s => s.bench.device);
  const busy = useStore(app, s => s.bench.busy);
  const safeCell = useStore(app, s => !!s.bench.cell && cellIsSafe(s.bench.cell.grams));
  if (device === Bench.READY && busy !== 'reboot') {
    return (
      <Btn
        kind="danger"
        label={t('prepare')}
        disabled={!safeCell}
        onPress={() => openSheet({name: 'arm'})}
      />
    );
  }
  return <Btn kind="line" label={t('reboot')} busy={busy === 'reboot'} onPress={reboot} />;
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  state: {gap: 4},
  headline: {flexDirection: 'row', alignItems: 'center', gap: 12},
  tag: {flexDirection: 'row', alignItems: 'center', gap: 5},
  cell: {paddingHorizontal: GUTTER, paddingTop: 12, paddingBottom: 6},
  cellHead: {flexDirection: 'row', alignItems: 'center', gap: 16},
});
