import React, {useState} from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Line, Path, Rect, Text as SvgText} from 'react-native-svg';
import {CELL_SAFE_MAX, CELL_SAFE_MIN} from '../protocol/devices';
import {useGround} from './kit';
import {F} from './theme';

const SPAN = 60;
const H = 62;

/**
 * Regla de la celda en reposo. La franja llena es el rango en el que se puede
 * encender: a la derecha termina en +5 g porque desde +10 g el firmware cree que
 * ya hay empuje y corta el encendedor.
 */
export function CellScale({grams}: {grams: number | null}) {
  const g = useGround();
  const [w, setW] = useState(0);
  const x = (v: number) => ((Math.min(Math.max(v, -SPAN), SPAN) + SPAN) / (2 * SPAN)) * (w - 4) + 2;
  const safe = grams !== null && grams > CELL_SAFE_MIN && grams <= CELL_SAFE_MAX;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={e => setW(e.nativeEvent.layout.width)}
      style={styles.box}>
      {w > 0 ? (
        <Svg width={w} height={H}>
          <Rect
            x={x(CELL_SAFE_MIN)}
            y={18}
            width={x(CELL_SAFE_MAX) - x(CELL_SAFE_MIN)}
            height={16}
            fill={g.ink}
            opacity={0.22}
          />
          {Array.from({length: 25}, (_, i) => -SPAN + i * 5).map(v => (
            <Line
              key={v}
              x1={x(v)}
              x2={x(v)}
              y1={v % 25 === 0 ? 18 : 26}
              y2={34}
              stroke={v % 25 === 0 ? g.ink : g.soft}
              strokeWidth={v % 25 === 0 ? 2 : 1}
            />
          ))}
          <Line x1={2} x2={w - 2} y1={34} y2={34} stroke={g.soft} strokeWidth={1} />
          {[-50, -25, 0, 25, 50].map(v => (
            <SvgText
              key={v}
              x={x(v)}
              y={53}
              fontSize={14}
              fontFamily={F.medium}
              fill={g.soft}
              textAnchor="middle">
              {v > 0 ? `+${v}` : String(v).replace('-', '−')}
            </SvgText>
          ))}
          {grams !== null ? (
            <Path d={`M${x(grams) - 9} 0h18l-9 17z`} fill={safe ? g.ink : g.accent} />
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({box: {height: H, marginTop: 10}});
