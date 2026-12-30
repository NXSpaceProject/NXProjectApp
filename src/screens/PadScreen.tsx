import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Circle, Line} from 'react-native-svg';
import {Key, useNum, useT} from '../i18n';
import {app} from '../session/controller';
import {AccelSample, magnitude} from '../session/FlightSession';
import {createStore, useStore} from '../session/store';
import {settingsStore, updateSettings} from '../storage/settings';
import {Btn, Check, Digits, Group, Row, T, useGround, useNow} from '../ui/kit';
import {openPicker} from '../ui/nav';
import {Screen} from '../ui/Screen';
import {GUTTER} from '../ui/theme';

const ITEMS: Key[] = ['pad1', 'pad2', 'pad3', 'pad4', 'pad5', 'pad6'];

/** Fuera del componente para que siga corriendo al cambiar de pestaña. */
const clock = createStore<{endsAt: number | null; left: number; span: number}>({
  endsAt: null,
  left: 300000,
  span: 300000,
});

export function PadScreen() {
  const t = useT();
  const checks = useStore(settingsStore, s => s.padChecks);
  const left = ITEMS.filter(k => !checks.includes(k)).length;
  const toggle = (k: Key) =>
    updateSettings({padChecks: checks.includes(k) ? checks.filter(x => x !== k) : [...checks, k]});
  const running = useStore(clock, s => s.endsAt !== null);
  const span = useStore(clock, s => s.span);
  const minutes = (m: number) => ({value: m * 60000, label: `${m} min`});
  return (
    <Screen
      title={t('padTitle')}
      state={<Clock />}
      footer={<Btn kind={running ? 'line' : 'solid'} label={t(running ? 'pause' : 'start')} onPress={toggleClock} />}>
      <Group>
        <Row
          label={t('padSpan')}
          value={`${span / 60000} min`}
          onPress={() =>
            openPicker({
              title: t('padSpan'),
              text: t('padSpanHint'),
              value: span,
              options: [1, 5, 10].map(minutes),
              onPick: v => clock.set({endsAt: null, left: v, span: v}),
            })
          }
        />
        <Tilt />
      </Group>
      <Group title={t('padList')} right={left ? t('listLeft', {n: left}) : t('listDone')}>
        {ITEMS.map(k => (
          <Check key={k} ok={checks.includes(k)} label={t(k)} onPress={() => toggle(k)} />
        ))}
        {checks.length ? <Row label={t('clear')} alert onPress={() => updateSettings({padChecks: []})} /> : null}
      </Group>
    </Screen>
  );
}

const toggleClock = () => {
  const {endsAt, left} = clock.get();
  clock.set(
    endsAt === null ? {endsAt: Date.now() + left} : {endsAt: null, left: Math.max(0, endsAt - Date.now())},
  );
};

function Clock() {
  const t = useT();
  const {endsAt, left} = useStore(clock, s => s);
  const now = useNow(200, endsAt !== null);
  // Después de cero sigue contando hacia adelante, como T+.
  const ms = endsAt === null ? left : endsAt - now;
  const s = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
  const text = `T${ms > 0 ? '−' : '+'}${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return (
    <View style={styles.clock}>
      <Digits value={text} size={76} />
      <T soft>{t('padClockHint')}</T>
    </View>
  );
}

type Axis = 'x' | 'y' | 'z';
const AXES: Axis[] = ['x', 'y', 'z'];
const DEG = 180 / Math.PI;

/** El eje del cohete es el que más gravedad recibe; los otros dos dan la inclinación. */
function tiltOf(a: AccelSample): {axis: Axis; u: number; v: number} | null {
  const total = magnitude(a);
  // Fuera de 1 g ± 25 % no está quieto y el acelerómetro no indica la vertical.
  if (total < 7.4 || total > 12.3) {
    return null;
  }
  const axis = AXES.reduce((m, k) => (Math.abs(a[k]) > Math.abs(a[m]) ? k : m));
  const [p, q] = AXES.filter(k => k !== axis);
  return {axis, u: Math.asin(a[p] / total) * DEG, v: Math.asin(a[q] / total) * DEG};
}

function Tilt() {
  const t = useT();
  const num = useNum();
  const g = useGround();
  const accel = useStore(app, s => (s.phase === 'online' && s.kind === 'flight' ? s.flight.accel : null));
  const [zero, setZero] = useState({axis: 'y' as Axis, u: 0, v: 0});
  const raw = accel ? tiltOf(accel) : null;
  if (!raw) {
    return <Row label={t('padTilt')} sub={t(accel ? 'padTiltMoving' : 'padTiltHint')} />;
  }
  const base = zero.axis === raw.axis ? zero : {u: 0, v: 0};
  const u = raw.u - base.u;
  const v = raw.v - base.v;
  const angle = Math.hypot(u, v);
  const S = 132;
  const MAX = 12;
  const k = (S / 2 - 12) / MAX;
  const cap = Math.min(1, MAX / Math.max(angle, 0.001));
  return (
    <View style={styles.tiltBox}>
      <T v="row">{t('padTilt')}</T>
      <View style={styles.tilt}>
        <Svg width={S} height={S}>
          {[4, 8, 12].map(d => (
            <Circle key={d} cx={S / 2} cy={S / 2} r={d * k} stroke={g.soft} strokeWidth={1.2} fill="none" />
          ))}
          <Line x1={S / 2} x2={S / 2} y1={6} y2={S - 6} stroke={g.line} />
          <Line y1={S / 2} y2={S / 2} x1={6} x2={S - 6} stroke={g.line} />
          <Circle
            cx={S / 2 + u * cap * k}
            cy={S / 2 - v * cap * k}
            r={9}
            fill={angle > 8 ? g.accent : g.ink}
          />
        </Svg>
        <View style={styles.fill}>
          <Digits value={num(angle, 1)} size={52} unit="°" />
          <T soft>{t('padAxis', {a: raw.axis.toUpperCase()})}</T>
          <Btn kind="line" label={t('padZero')} onPress={() => setZero(raw)} style={styles.gap} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  clock: {gap: 6},
  tiltBox: {paddingHorizontal: GUTTER, paddingVertical: 14, gap: 12},
  tilt: {flexDirection: 'row', alignItems: 'center', gap: 22},
  gap: {marginTop: 12},
});
