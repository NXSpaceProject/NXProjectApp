import React, {useMemo} from 'react';
import {StyleSheet, useWindowDimensions, View} from 'react-native';
import {Key, useNum, useT} from '../i18n';
import {Flight} from '../protocol/devices';
import {app, flightCsv, resetPeak} from '../session/controller';
import {G0, magnitude} from '../session/FlightSession';
import {useStore} from '../session/store';
import {ConnectActions, ConnectBody, ConnectState} from '../ui/Connect';
import {Btn, Digits, Group, Row, T, useGround} from '../ui/kit';
import {Plot, Series} from '../ui/Plot';
import {Screen} from '../ui/Screen';
import {shareFile} from '../ui/share';
import {GUTTER, panelWidth} from '../ui/theme';
import {DeviceTag} from './BenchScreen';

const label = (state: number): Key => (state >= 0 && state <= 10 ? (`fl_${state}` as Key) : 'st_other');

export function RocketScreen() {
  const t = useT();
  const online = useStore(app, s => s.phase === 'online' && s.kind === 'flight');
  const share = () => {
    const csv = flightCsv();
    if (csv) {
      shareFile(`nx-telemetria-${Date.now()}.csv`, csv);
    }
  };
  return (
    <Screen
      title={t('rocketIntro')}
      state={online ? <FlightState /> : <ConnectState kind="flight" />}
      footer={
        online ? (
          <Btn icon="share" label={t('shareTelemetry')} onPress={share} />
        ) : (
          <ConnectActions kind="flight" />
        )
      }>
      {online ? <Telemetry /> : <ConnectBody kind="flight" />}
    </Screen>
  );
}

function FlightState() {
  const t = useT();
  const g = useGround();
  const device = useStore(app, s => s.flight.device);
  const deaf = useStore(app, s => s.flight.answers === false);
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      <View style={styles.headline}>
        <T v="state" adjustsFontSizeToFit numberOfLines={1} style={styles.fill}>
          {device === null ? t('st_reading') : t(label(device), {n: device})}
        </T>
        <DeviceTag />
      </View>
      {deaf ? (
        <T v="strong" color={g.accent}>
          {t('fl_deaf')}
        </T>
      ) : null}
    </View>
  );
}

function Telemetry() {
  const t = useT();
  const num = useNum();
  const g = useGround();
  const {width} = useWindowDimensions();
  const f = useStore(app, s => s.flight);
  const {accel, history, timeline} = f;
  const series = useMemo<Series[]>(() => {
    const t1 = history[history.length - 1]?.at ?? 0;
    return [{pts: history.map(a => ({x: (a.at - t1) / 1000, y: magnitude(a) / G0})), color: g.curve}];
  }, [history, g.curve]);
  const start = timeline[0]?.at ?? 0;

  return (
    <>
      <Group title={t('accel')}>
        <View style={styles.accel}>
          <View style={styles.figures}>
            <Digits value={accel ? num(magnitude(accel) / G0, 2) : '–'} size={64} unit="g" />
            <View style={styles.axes}>
              {(['x', 'y', 'z'] as const).map(k => (
                <View key={k} style={styles.axis}>
                  <T soft>{k.toUpperCase()}</T>
                  <T v="label">{accel ? num(accel[k], 2) : '–'} m/s²</T>
                </View>
              ))}
            </View>
          </View>
          <Plot
            series={series}
            width={panelWidth(width) - GUTTER * 2}
            height={170}
            ink={g.soft}
            grid={g.line}
            yUnit="g"
            minSpan={2}
          />
        </View>
        <View style={styles.peak}>
          <T v="row" style={styles.fill}>
            {t('peakG', {v: num(f.peakG, 2)})}
          </T>
          <Btn kind="line" label={t('resetPeak')} onPress={resetPeak} />
        </View>
      </Group>

      {timeline.length ? (
        <Group title={t('phases')}>
          {timeline.map((p, i) => (
            <Row
              key={`${p.state}-${p.at}`}
              label={t(label(p.state), {n: p.state})}
              value={i === 0 && p.state === Flight.READY ? '0 s' : `+${num((p.at - start) / 1000, 1)} s`}
            />
          ))}
        </Group>
      ) : null}

      <Group title={t('flash')}>
        <T soft style={styles.logs}>
          {f.logs || t('flashNone')}
        </T>
      </Group>
    </>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  state: {gap: 4},
  headline: {flexDirection: 'row', alignItems: 'center', gap: 12},
  accel: {paddingHorizontal: GUTTER, paddingTop: 14, paddingBottom: 6, gap: 12},
  figures: {flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between'},
  axes: {gap: 2},
  axis: {flexDirection: 'row', justifyContent: 'space-between', gap: 14, minWidth: 116},
  peak: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: GUTTER, paddingVertical: 10},
  logs: {paddingHorizontal: GUTTER, paddingVertical: 14},
});
