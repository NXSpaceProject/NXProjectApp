import React, {ReactNode, useMemo, useState} from 'react';
import {Alert, StyleSheet, useWindowDimensions, View} from 'react-native';
import {fileBase, runToCsv, runToEng} from '../analysis/files';
import {analyze, Sample, specificImpulse, toNewtons} from '../analysis/metrics';
import {useNum, useT} from '../i18n';
import {useStore} from '../session/store';
import {deleteRun, MotorInfo, Run, runsStore, saveRun} from '../storage/runs';
import {Btn, Digits, Field, Group, IconBtn, parseNumber, Row, T} from '../ui/kit';
import {closeSheet, openPicker} from '../ui/nav';
import {Plot, Series, touchToX, xRange} from '../ui/Plot';
import {useWhen} from '../ui/runText';
import {Screen} from '../ui/Screen';
import {shareFile} from '../ui/share';
import {band, panelWidth, useTheme} from '../ui/theme';

const PLOT_PAD = 6;

export function RunDetail({id}: {id: string}) {
  const t = useT();
  const run = useStore(runsStore, s => s.runs.find(r => r.id === id));
  const remove = () =>
    Alert.alert(t('deleteAsk'), t('deleteText'), [
      {text: t('cancel'), style: 'cancel'},
      {
        text: t('delete'),
        style: 'destructive',
        onPress: () => {
          closeSheet();
          deleteRun(id);
        },
      },
    ]);
  return run ? (
    <Detail
      run={run}
      right={<IconBtn name="trash" label={t('delete')} onPress={remove} />}
    />
  ) : (
    <Screen sheet title={t('tabRuns')}>
      {null}
    </Screen>
  );
}

function ExportBar({run}: {run: Run}) {
  const t = useT();
  const eng = useMemo(() => runToEng(run), [run]);
  return (
    <View style={styles.exports}>
      <Btn
        style={styles.fill}
        label={t('exportCsv')}
        onPress={() => shareFile(`${fileBase(run)}.csv`, runToCsv(run))}
      />
      {eng ? (
        <Btn
          style={styles.fill}
          kind="line"
          label={t('exportEng')}
          onPress={() => shareFile(`${fileBase(run)}.eng`, eng)}
        />
      ) : null}
    </View>
  );
}

function Detail({run, right}: {run: Run; right: ReactNode}) {
  const t = useT();
  const num = useNum();
  const when = useWhen();
  const g = useTheme();
  const {width} = useWindowDimensions();
  const w = panelWidth(width) - PLOT_PAD * 2;
  const m = useMemo(() => analyze(run.samples), [run]);
  const [other, setOther] = useState<string>('');
  const others = useStore(runsStore, s => s.runs);
  const [cursor, setCursor] = useState<Sample | null>(null);

  const series = useMemo<Series[]>(() => {
    // Alineadas al inicio del quemado: la demora del encendedor no es parte del motor.
    const line = (r: Run, color: string, extra: Partial<Series>): Series => {
      const from = analyze(r.samples)?.burnStart ?? 0;
      return {pts: r.samples.map(s => ({x: s.t - from, y: toNewtons(s.g)})), color, ...extra};
    };
    const versus = others.find(r => r.id === other);
    return [
      ...(versus ? [line(versus, g.versus, {width: 2, dash: '6 5'})] : []),
      line(run, g.curve, {dots: run.samples.length < 25}),
    ];
  }, [run, other, others, g]);

  const t0 = m?.burnStart ?? 0;
  const touch = (px: number) => {
    const x = touchToX(px, w, xRange(series)) + t0;
    setCursor(run.samples.reduce((a, b) => (Math.abs(b.t - x) < Math.abs(a.t - x) ? b : a)));
  };

  const nameOf = (r: Run) => `${r.motor.name || t('noName')} ${analyze(r.samples)?.designation ?? ''}`.trim();
  const versus = others.find(r => r.id === other);
  const compare = () =>
    openPicker({
      title: t('compare'),
      value: other,
      options: [
        {value: '', label: t('compareNone')},
        ...others
          .filter(r => r.id !== run.id)
          .slice(0, 30)
          .map(r => ({value: r.id, label: `${nameOf(r)}, ${when(r)}`})),
      ],
      onPick: setOther,
    });

  return (
    <Screen
      sheet
      title={run.motor.name || t('noName')}
      right={right}
      state={
        <View style={styles.hero}>
          <View style={styles.fill}>
            <T style={styles.designation} maxFontSizeMultiplier={1}>
              {m ? m.designation : '–'}
            </T>
            <T soft>{when(run)}</T>
          </View>
          <View style={styles.readout}>
            {cursor ? (
              <Digits value={num(toNewtons(cursor.g), 2)} size={44} unit="N" color={band.accent} />
            ) : m ? (
              <Digits value={num(m.peakN, 1)} size={44} unit="N" />
            ) : null}
            <T soft>{cursor ? `${num(cursor.t - t0, 2)} s` : t(m ? 'm_peak' : 'noThrust')}</T>
          </View>
        </View>
      }
      footer={<ExportBar run={run} />}>
      <Group note={m?.approximate ? t('approx', {n: m.samplesInBurn}) : undefined}>
        <View
          style={styles.plot}
          onStartShouldSetResponder={() => true}
          onResponderGrant={e => touch(e.nativeEvent.locationX - PLOT_PAD)}
          onResponderMove={e => touch(e.nativeEvent.locationX - PLOT_PAD)}
          onResponderRelease={() => setCursor(null)}
          onResponderTerminate={() => setCursor(null)}>
          <View pointerEvents="none">
            <Plot
              series={series}
              width={w}
              height={230}
              ink={g.soft}
              grid={g.line}
              yUnit="N"
              band={m ? {from: 0, to: m.burnTime, color: g.burn} : undefined}
              cursorX={cursor ? cursor.t - t0 : null}
            />
          </View>
        </View>
        {others.length > 1 ? (
          <Row label={t('compare')} value={versus ? nameOf(versus) : t('compareNone')} onPress={compare} />
        ) : null}
      </Group>

      {m ? (
        <Group title={t('result')}>
          <Row label={t('m_impulse')} value={`${num(m.impulse, 2)} N·s`} />
          <Row label={t('m_avg')} value={`${num(m.averageN, 1)} N`} />
          <Row label={t('m_burn')} value={`${num(m.burnTime, 2)} s`} />
          {run.motor.propellantG ? (
            <Row label={t('m_isp')} value={`${num(specificImpulse(m.impulse, run.motor.propellantG), 0)} s`} />
          ) : null}
          {m.burnStart > 0.05 ? <Row label={t('m_ignition')} value={`${num(m.burnStart, 2)} s`} /> : null}
        </Group>
      ) : null}

      <MotorForm run={run} />
    </Screen>
  );
}

function MotorForm({run}: {run: Run}) {
  const t = useT();
  const text = (n?: number) => (n ? String(n) : '');
  const [name, setName] = useState(run.motor.name);
  const [prop, setProp] = useState(text(run.motor.propellantG));
  const [total, setTotal] = useState(text(run.motor.totalG));
  const [dia, setDia] = useState(text(run.motor.diameterMm));
  const [len, setLen] = useState(text(run.motor.lengthMm));
  const save = () => {
    const motor: MotorInfo = {
      name: name.trim(),
      propellantG: parseNumber(prop),
      totalG: parseNumber(total),
      diameterMm: parseNumber(dia),
      lengthMm: parseNumber(len),
    };
    if (JSON.stringify(motor) !== JSON.stringify(run.motor)) {
      saveRun({...run, motor});
    }
  };
  return (
    <Group title={t('motor')}>
      <Field label={t('motorName')} value={name} onChange={setName} onBlur={save} placeholder={t('motorNameHint')} />
      <Field label={t('propellant')} placeholder={t('motorNameHint')} value={prop} onChange={setProp} onBlur={save} numeric unit="g" />
      <Field label={t('total')} placeholder={t('motorNameHint')} value={total} onChange={setTotal} onBlur={save} numeric unit="g" />
      <Field label={t('diameter')} placeholder={t('motorNameHint')} value={dia} onChange={setDia} onBlur={save} numeric unit="mm" />
      <Field label={t('length')} placeholder={t('motorNameHint')} value={len} onChange={setLen} onBlur={save} numeric unit="mm" />
    </Group>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  exports: {flexDirection: 'row', gap: 10},
  hero: {flexDirection: 'row', alignItems: 'flex-end', gap: 12},
  designation: {fontFamily: 'SairaExtraCondensed-Bold', fontSize: 76, lineHeight: 82},
  readout: {alignItems: 'flex-end', gap: 6},
  plot: {paddingHorizontal: PLOT_PAD, paddingVertical: 6},
});
