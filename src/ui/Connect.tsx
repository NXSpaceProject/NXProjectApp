import React from 'react';
import {ActivityIndicator, Linking, StyleSheet, View} from 'react-native';
import {useT} from '../i18n';
import {DeviceKind} from '../protocol/devices';
import {app, choose, connect, disconnect} from '../session/controller';
import {useStore} from '../session/store';
import {runsStore} from '../storage/runs';
import {Btn, Group, Row, T, useGround} from './kit';
import {LastRun} from './LastRun';
import {goTab} from './nav';

/** Todo lo que pasa entre "sin conexión" y "en línea", para cualquiera de los dos equipos. */
export function ConnectState({kind}: {kind: DeviceKind}) {
  const t = useT();
  const g = useGround();
  const phase = useStore(app, s => s.phase);
  const online = useStore(app, s => s.kind);
  const issue = useStore(app, s => s.issue);
  const found = useStore(app, s => s.found.length > 0);

  let title = t('disconnected');
  let text = issue ? t(`issue_${issue}`) : t(kind === 'bench' ? 'benchHint' : 'rocketHint');
  if (phase === 'online') {
    text = t(online === 'bench' ? 'otherKindBench' : 'otherKindRocket');
  } else if (phase === 'scanning') {
    title = t('scanning');
    text = t(found ? 'pickDevice' : 'scanningHint');
  } else if (phase !== 'off') {
    title = t(phase === 'identifying' ? 'connecting' : phase);
    text = phase === 'identifying' ? t('identifyingHint') : issue ? t(`issue_${issue}`) : ' ';
  }
  const working = phase !== 'off' && phase !== 'online';
  return (
    <View style={styles.block} accessibilityLiveRegion="polite">
      <View style={styles.busy}>
        <T v="state" adjustsFontSizeToFit numberOfLines={1} style={styles.shrink}>
          {title}
        </T>
        {working ? <ActivityIndicator color={g.accent} size="large" /> : null}
      </View>
      <T soft={!issue || working} color={issue && phase === 'off' ? g.accent : undefined}>
        {text}
      </T>
    </View>
  );
}

export function ConnectBody({kind}: {kind: DeviceKind}) {
  const t = useT();
  const phase = useStore(app, s => s.phase);
  const issue = useStore(app, s => s.issue);
  const found = useStore(app, s => s.found);
  const last = useStore(runsStore, s => s.runs[0]);

  if (phase === 'scanning') {
    const list = (known: boolean) =>
      found
        .filter(d => !!d.known === known)
        .map(d => (
          <Row key={d.id} label={d.name} sub={d.id} value={`${d.rssi ?? '–'} dBm`} onPress={() => choose(d)} />
        ));
    const known = list(true);
    const others = list(false);
    return (
      <>
        {known.length ? <Group title={t('modules')}>{known}</Group> : null}
        {others.length ? <Group title={t('otherDevices')}>{others}</Group> : null}
      </>
    );
  }
  return (
    <>
      {phase === 'off' && issue === 'permissionBlocked' ? (
        <Group>
          <Row label={t('openSettings')} onPress={() => Linking.openSettings()} />
        </Group>
      ) : null}
      {kind === 'bench' && last ? <LastRun run={last} tall /> : null}
      {phase === 'off' ? (
        <Group note={t('demoNote')}>
          <Row label={t('demo')} onPress={() => connect(kind, true)} />
        </Group>
      ) : null}
    </>
  );
}

export function ConnectActions({kind}: {kind: DeviceKind}) {
  const t = useT();
  const phase = useStore(app, s => s.phase);
  const online = useStore(app, s => s.kind);
  if (phase === 'online') {
    return (
      <>
        <Btn
          label={t(online === 'bench' ? 'goBench' : 'goRocket')}
          onPress={() => goTab(online === 'bench' ? 'bench' : 'rocket')}
        />
        <Btn kind="line" label={t('disconnect')} onPress={disconnect} />
      </>
    );
  }
  if (phase !== 'off') {
    return <Btn kind="line" label={t('cancel')} onPress={disconnect} />;
  }
  return (
    <Btn
      icon="bluetooth"
      label={t(kind === 'bench' ? 'connectBench' : 'connectRocket')}
      onPress={() => connect(kind)}
    />
  );
}

const styles = StyleSheet.create({
  block: {gap: 4},
  busy: {flexDirection: 'row', alignItems: 'center', gap: 16},
  shrink: {flexShrink: 1, flexGrow: 1},
});
