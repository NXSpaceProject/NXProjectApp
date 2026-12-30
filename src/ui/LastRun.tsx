import React, {memo, useMemo} from 'react';
import {Pressable, StyleSheet, useWindowDimensions, View} from 'react-native';
import {analyze, toNewtons} from '../analysis/metrics';
import {useNum, useT} from '../i18n';
import {Run} from '../storage/runs';
import {Icon} from './Icon';
import {Group, T, useGround} from './kit';
import {openSheet} from './nav';
import {Plot, Series, Spark} from './Plot';
import {useWhen} from './runText';
import {GUTTER, panelWidth} from './theme';

const SPAN = {x0: 0, x1: 0};

/** Resumen de un ensayo; se toca para ver el detalle. `tall` muestra la curva con sus ejes. */
export const LastRun = memo(function LastRun({run, tall}: {run: Run; tall?: boolean}) {
  const t = useT();
  const num = useNum();
  const when = useWhen();
  const g = useGround();
  const {width} = useWindowDimensions();
  const m = useMemo(() => analyze(run.samples), [run]);
  const series = useMemo<Series[]>(() => {
    // Desde el inicio del quemado: la demora del encendedor no es parte del motor.
    const from = m?.burnStart ?? 0;
    const all = run.samples.map(s => ({x: s.t - from, y: toNewtons(s.g)}));
    const first = Math.max(0, all.findIndex(p => p.x >= 0));
    const pts = all.slice(first);
    const before = all[first - 1];
    if (before && pts[0].x > 0) {
      // El cruce por cero segundos cae entre dos mediciones.
      const k = -before.x / (pts[0].x - before.x);
      pts.unshift({x: 0, y: before.y + (pts[0].y - before.y) * k});
    }
    return [{pts, color: g.curve, dots: pts.length < 25}];
  }, [run, m, g.curve]);
  return (
    <Group title={t('lastRun')}>
      <Pressable
        accessibilityRole="button"
        onPress={() => openSheet({name: 'run', id: run.id})}
        style={({pressed}) => [styles.body, pressed && styles.pressed]}>
        <View style={styles.line}>
          <T v="title">{m ? m.designation : '–'}</T>
          <View style={styles.fill}>
            <T v="strong">{m ? `${num(m.peakN, 1)} N, ${num(m.impulse, 1)} N·s` : t('noThrust')}</T>
            <T v="small" soft>
              {when(run)}
            </T>
          </View>
          {tall ? <Icon name="next" color={g.soft} size={20} /> : <Spark pts={series[0].pts} width={76} height={40} color={g.curve} />}
        </View>
        {tall && m ? (
          <Plot
            series={series}
            width={panelWidth(width) - GUTTER * 2}
            height={190}
            ink={g.soft}
            grid={g.line}
            yUnit="N"
            span={SPAN}
          />
        ) : null}
      </Pressable>
    </Group>
  );
});

const styles = StyleSheet.create({
  fill: {flex: 1},
  body: {paddingHorizontal: GUTTER, paddingVertical: 12, gap: 10},
  line: {flexDirection: 'row', alignItems: 'center', gap: 14},
  pressed: {opacity: 0.6},
});
