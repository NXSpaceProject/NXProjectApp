import React, {useState} from 'react';
import {StyleSheet, useWindowDimensions, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {toNewtons} from '../analysis/metrics';
import {Key, useNum, useT} from '../i18n';
import {Bench} from '../protocol/devices';
import {abort, app, AppState, cancelCountdown, declareSafe} from '../session/controller';
import {useStore} from '../session/store';
import {settingsStore} from '../storage/settings';
import {Btn, Digits, HoldBtn, OnGround, T, useNow} from '../ui/kit';
import {Plot} from '../ui/Plot';
import {band, GUTTER, live, RADIUS} from '../ui/theme';

/** Mientras algo pueda quemar, esta pantalla tapa todo lo demás. */
export const isLive = (s: AppState): boolean =>
  s.countdownEnds !== null ||
  s.bench.igniter !== 'safe' ||
  (s.run !== null && s.bench.device === Bench.BURNING);

export function LiveScreen() {
  const counting = useStore(app, s => s.countdownEnds !== null);
  return counting ? <Countdown /> : <Burning />;
}

function Countdown() {
  const t = useT();
  const inset = useSafeAreaInsets();
  const {width} = useWindowDimensions();
  const ends = useStore(app, s => s.countdownEnds) ?? 0;
  const left = Math.max(0, Math.ceil((ends - useNow(100)) / 1000));
  return (
    <OnGround value={band}>
      <View style={[styles.fill, {backgroundColor: band.bg, paddingTop: inset.top}]}>
        <View style={styles.count} accessibilityLiveRegion="assertive">
          <T v="head">{t('lv_count')}</T>
          <Digits value={String(left)} size={Math.min(width * 0.86, 340)} />
        </View>
        <View style={[styles.actions, {paddingBottom: inset.bottom + 16}]}>
          <Btn tall label={t('cancel')} onPress={cancelCountdown} />
        </View>
      </View>
    </OnGround>
  );
}

/** Los ejes ya están dibujados mientras se espera el empuje. */
const SPAN = {x0: 0, x1: 5};

function Burning() {
  const t = useT();
  const num = useNum();
  const inset = useSafeAreaInsets();
  const {fontScale} = useWindowDimensions();
  // Lo que queda entre el aviso y ABORTAR manda: primero las lecturas, y la curva sólo si entra.
  const [area, setArea] = useState({w: 0, h: 0});
  const [readings, setReadings] = useState(0);
  const plotH = area.h - readings - 6;
  const tight = area.h < 205;
  const b = useStore(app, s => s.bench);
  const run = useStore(app, s => s.run);
  const online = useStore(app, s => s.phase === 'online');
  const cutoffS = useStore(settingsStore, s => s.cutoffS);
  const now = useNow(100);

  const burning = b.device === Bench.BURNING && b.igniter === 'safe';
  const elapsed = b.firedAt ? Math.max(0, (now - b.firedAt) / 1000) : null;
  const samples = run?.samples ?? [];
  const last = samples[samples.length - 1];
  const peak = samples.reduce((m, s) => Math.max(m, s.g), 0);

  let title: Key = burning ? 'lv_burning' : b.igniter === 'live' ? 'lv_igniter' : 'lv_unknown';
  let text: Key = burning ? 'lvd_burning' : b.igniter === 'live' ? 'lvd_igniter' : 'lvd_unknown';
  if (!online) {
    title = 'lv_lost';
    text = burning ? 'lvd_lostBurn' : 'lvd_lost';
  }
  const note =
    b.abort === 'sending'
      ? t('aborting')
      : b.abort === 'unconfirmed'
        ? t(online ? 'abortRetry' : 'abortQueued')
        : !burning && online && cutoffS > 0 && elapsed !== null
          ? t('cutoffIn', {s: Math.max(0, Math.ceil(cutoffS - elapsed))})
          : null;

  return (
    <OnGround value={live}>
      <View style={[styles.fill, {backgroundColor: live.bg, paddingTop: inset.top}]}>
        <View style={styles.top} accessibilityLiveRegion="assertive">
          <T v="alarm" adjustsFontSizeToFit numberOfLines={1}>
            {t(title)}
          </T>
          <T v="strong" style={{minHeight: 46 * Math.min(fontScale, 1.35)}}>
            {t(text)}
            {note ? ` ${note}` : ''}
          </T>
        </View>

        <View
          style={styles.area}
          onLayout={e => setArea({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})}>
          <View style={[styles.panel, {borderColor: live.line}]}>
            <View onLayout={e => setReadings(e.nativeEvent.layout.height)}>
              {/* Sin enlace no hay empuje que mostrar: si falta lugar, es lo primero que sale. */}
              {online || !tight ? (
                <View style={[styles.thrust, {borderColor: live.line}]}>
                  <T soft>{t('thrust')}</T>
                  <Digits
                    value={online && last ? num(Math.max(0, toNewtons(last.g)), 1) : '–'}
                    size={tight ? 38 : area.h < 330 ? 64 : 104}
                    unit="N"
                  />
                </View>
              ) : null}
              <View style={styles.pair}>
                <View style={styles.reading}>
                  <T soft>{t('peak')}</T>
                  <Digits value={last ? num(toNewtons(peak), 1) : '–'} size={tight ? 26 : 34} unit="N" />
                </View>
                <View style={[styles.reading, styles.second, {borderColor: live.line}]}>
                  <T soft>{t('sinceFire')}</T>
                  <Digits value={elapsed === null ? '–' : num(elapsed, 1)} size={tight ? 26 : 34} unit="s" />
                </View>
              </View>
            </View>
            {readings > 0 && plotH > 100 ? (
              <View style={[styles.plot, {height: plotH, borderColor: live.line}]}>
                <Plot
                  series={[
                    {pts: samples.map(s => ({x: s.t, y: toNewtons(s.g)})), color: live.curve, width: 4, dots: samples.length < 25},
                  ]}
                  width={area.w - 2}
                  height={Math.min(plotH - 6, 300)}
                  ink={live.ink}
                  grid={live.line}
                  yUnit="N"
                  minSpan={5}
                  span={SPAN}
                />
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.actions, {paddingBottom: inset.bottom + 16}]}>
          {!online ? (
            <HoldBtn kind="line" label={t('cutPower')} holding={t('holding')} onDone={declareSafe} />
          ) : null}
          <Btn huge label={t('abort')} onPress={abort} />
        </View>
      </View>
    </OnGround>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  count: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8},
  top: {paddingHorizontal: GUTTER, paddingTop: 14, gap: 4},
  area: {flex: 1, margin: GUTTER, marginBottom: 0, overflow: 'hidden'},
  panel: {
    borderWidth: 1,
    borderRadius: RADIUS,
    overflow: 'hidden',
  },
  thrust: {paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12, gap: 6, borderBottomWidth: 1},
  pair: {flexDirection: 'row'},
  reading: {flex: 1, paddingHorizontal: 14, paddingVertical: 9, gap: 3},
  second: {borderLeftWidth: 1},
  plot: {justifyContent: 'flex-end', paddingBottom: 4, borderTopWidth: 1},
  actions: {paddingHorizontal: GUTTER, paddingTop: 14, gap: 12},
});
