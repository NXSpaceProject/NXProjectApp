import {errorCodes, isErrorWithCode, pick} from '@react-native-documents/picker';
import React, {memo, useMemo, useState} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {parseCsv} from '../analysis/files';
import {analyze} from '../analysis/metrics';
import {Key, useNum, useT} from '../i18n';
import {useStore} from '../session/store';
import {MAX_SAMPLES, newRunId, Run, runsStore, saveRun} from '../storage/runs';
import {Group, IconBtn, T, useGround} from '../ui/kit';
import {openSheet} from '../ui/nav';
import {Spark} from '../ui/Plot';
import {useWhen} from '../ui/runText';
import {Screen} from '../ui/Screen';
import {GUTTER, useTheme} from '../ui/theme';

/** Alcanza de sobra para MAX_SAMPLES renglones. */
const MAX_FILE = 4e6;

export function RunsScreen() {
  const t = useT();
  const g = useTheme();
  const runs = useStore(runsStore, s => s.runs);
  const loaded = useStore(runsStore, s => s.loaded);
  const failed = useStore(runsStore, s => s.failed);
  const [problem, setProblem] = useState<Key | null>(null);

  const importCsv = async () => {
    setProblem(null);
    try {
      const [file] = await pick({type: '*/*'});
      if ((file.size ?? 0) > MAX_FILE) {
        setProblem('importBig');
        return;
      }
      const samples = parseCsv(await (await fetch(file.uri)).text());
      if (samples.length > MAX_SAMPLES) {
        setProblem('importBig');
        return;
      }
      if (!analyze(samples)) {
        setProblem('importBad');
        return;
      }
      const run: Run = {
        id: newRunId(),
        source: 'csv',
        startedAt: Date.now(),
        status: 'complete',
        samples,
        motor: {name: (file.name ?? '').replace(/\.\w+$/, '')},
      };
      await saveRun(run);
      openSheet({name: 'run', id: run.id});
    } catch (e) {
      if (!(isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED)) {
        setProblem('importFail');
      }
    }
  };

  return (
    <Screen
      title={t('tabRuns')}
      right={<IconBtn name="import" label={t('importCsv')} onPress={importCsv} />}>
      {problem || failed ? (
        <T v="strong" color={g.accent} accessibilityLiveRegion="polite">
          {t(problem ?? 'storageFail')}
        </T>
      ) : null}
      {loaded && runs.length === 0 ? (
        <View style={styles.empty}>
          <T v="head">{t('runsEmpty')}</T>
          <T soft>{t('runsEmptyHint')}</T>
        </View>
      ) : null}
      {runs.length ? (
        <Group note={t('runsEmptyHint')}>
          {runs.map(r => (
            <RunRow key={r.id} run={r} />
          ))}
        </Group>
      ) : null}
    </Screen>
  );
}

const RunRow = memo(function RunRow({run}: {run: Run}) {
  const t = useT();
  const num = useNum();
  const when = useWhen();
  const g = useGround();
  const m = useMemo(() => analyze(run.samples), [run]);
  const pts = useMemo(() => run.samples.map(s => ({x: s.t, y: s.g})), [run]);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => openSheet({name: 'run', id: run.id})}
      style={({pressed}) => [styles.row, pressed && styles.pressed]}>
      <T v="title" numberOfLines={1} style={styles.designation}>
        {m ? m.designation : '–'}
      </T>
      <View style={styles.fill}>
        <T v="strong" numberOfLines={1}>
          {run.motor.name || t('noName')}
        </T>
        <T soft>{m ? `${num(m.peakN, 1)} N, ${num(m.impulse, 1)} N·s` : t('noThrust')}</T>
        <T v="small" soft>
          {when(run)}
        </T>
      </View>
      <Spark pts={pts} width={76} height={44} color={g.curve} />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  fill: {flex: 1},
  empty: {gap: 8},
  row: {flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: GUTTER},
  designation: {minWidth: 56},
  pressed: {opacity: 0.6},
});
