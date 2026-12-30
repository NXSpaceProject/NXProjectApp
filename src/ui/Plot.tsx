import React, {memo, useMemo} from 'react';
import Svg, {Circle, Line, Path, Rect, Text as SvgText} from 'react-native-svg';
import {ticks} from '../analysis/metrics';
import {useNum} from '../i18n';
import {F} from './theme';

export interface Point {
  x: number;
  y: number;
}

export interface Series {
  pts: Point[];
  color: string;
  width?: number;
  /** Muestra cada medición: con pocos puntos la línea sola engaña. */
  dots?: boolean;
  dash?: string;
}

interface Props {
  series: Series[];
  width: number;
  height: number;
  ink: string;
  grid: string;
  xUnit?: string;
  yUnit?: string;
  /** Rango vertical mínimo, para que el ruido en reposo no parezca una curva. */
  minSpan?: number;
  includeZero?: boolean;
  /** Rango horizontal mínimo, para que los ejes no salten cuando empieza a llegar la curva. */
  span?: Scale;
  band?: {from: number; to: number; color: string};
  cursorX?: number | null;
}

const L = 44;
const R = 12;
const TOP = 12;
const B = 26;

export interface Scale {
  x0: number;
  x1: number;
}
/** Con un ciclo: `Math.min(...lista)` revienta la pila si la lista es muy larga. */
function extent(series: Series[], key: 'x' | 'y', from: number, to: number): [number, number] {
  let lo = from;
  let hi = to;
  for (const s of series) {
    for (const p of s.pts) {
      lo = Math.min(lo, p[key]);
      hi = Math.max(hi, p[key]);
    }
  }
  return [lo, hi];
}

/** Rango horizontal: lo usa también quien traduce un toque a un tiempo. */
export function xRange(series: Series[]): Scale {
  const [x0, x1] = extent(series, 'x', Infinity, -Infinity);
  if (x0 > x1) {
    return {x0: 0, x1: 1};
  }
  return {x0, x1: x1 > x0 ? x1 : x0 + 1};
}
export const touchToX = (px: number, width: number, {x0, x1}: Scale): number =>
  x0 + (Math.min(Math.max(px - L, 0), width - L - R) / (width - L - R)) * (x1 - x0);

/** Tramos rectos entre mediciones: una curva suavizada inventaría datos. */
export const Plot = memo(function Plot({
  series,
  width,
  height,
  ink,
  grid,
  xUnit = 's',
  yUnit = '',
  minSpan = 1,
  includeZero = true,
  span,
  band,
  cursorX,
}: Props) {
  const m = useMemo(() => {
    const own = xRange(series);
    const x0 = span ? Math.min(span.x0, own.x0) : own.x0;
    const x1 = span ? Math.max(span.x1, own.x1) : own.x1;
    let [y0, y1] = extent(series, 'y', includeZero ? 0 : Infinity, includeZero ? 0 : -Infinity);
    if (!Number.isFinite(y0) || !Number.isFinite(y1)) {
      y0 = 0;
      y1 = minSpan;
    }
    if (y1 - y0 < minSpan) {
      y1 = y0 + minSpan;
    }
    y1 += (y1 - y0) * 0.06;
    const sx = (x: number) => L + ((x - x0) / (x1 - x0)) * (width - L - R);
    const sy = (y: number) => height - B - ((y - y0) / (y1 - y0)) * (height - B - TOP);
    return {
      sx,
      sy,
      xt: ticks(x0, x1, 5),
      yt: ticks(y0, y1, 4),
      paths: series.map(s =>
        s.pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(''),
      ),
    };
  }, [series, width, height, minSpan, includeZero, span]);

  const num = useNum();
  const tick = (v: number) => num(v, (String(v).split('.')[1] ?? '').length);
  const text = {fill: ink, fontSize: 13, fontFamily: F.medium};
  return (
    <Svg width={width} height={height}>
      {band ? (
        <Rect
          x={m.sx(band.from)}
          y={TOP}
          width={Math.max(0, m.sx(band.to) - m.sx(band.from))}
          height={height - B - TOP}
          fill={band.color}
        />
      ) : null}
      {m.yt.map((y, i) => (
        <React.Fragment key={`y${y}`}>
          <Line x1={L} x2={width - R} y1={m.sy(y)} y2={m.sy(y)} stroke={grid} strokeWidth={y === 0 ? 1.5 : 1} />
          <SvgText {...text} x={L - 6} y={m.sy(y) + 4} textAnchor="end">
            {i === m.yt.length - 1 && yUnit ? `${tick(y)} ${yUnit}` : tick(y)}
          </SvgText>
        </React.Fragment>
      ))}
      {m.xt.map((x, i) => (
        <SvgText
          key={`x${x}`}
          {...text}
          x={Math.min(m.sx(x), width - R - 10)}
          y={height - 7}
          textAnchor="middle">
          {i === m.xt.length - 1 ? `${tick(x)} ${xUnit}` : tick(x)}
        </SvgText>
      ))}
      {series.map((s, i) => (
        <React.Fragment key={i}>
          <Path
            d={m.paths[i]}
            stroke={s.color}
            strokeWidth={s.width ?? 3}
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={s.dash}
            fill="none"
          />
          {s.dots
            ? s.pts.map((p, k) => <Circle key={k} cx={m.sx(p.x)} cy={m.sy(p.y)} r={3.5} fill={s.color} />)
            : null}
        </React.Fragment>
      ))}
      {cursorX !== null && cursorX !== undefined ? (
        <Line x1={m.sx(cursorX)} x2={m.sx(cursorX)} y1={TOP} y2={height - B} stroke={ink} strokeWidth={1.5} />
      ) : null}
    </Svg>
  );
});

/** Miniatura para la lista de ensayos. */
export const Spark = memo(function Spark({
  pts,
  width,
  height,
  color,
}: {
  pts: Point[];
  width: number;
  height: number;
  color: string;
}) {
  const d = useMemo(() => {
    if (pts.length < 2) {
      return '';
    }
    const {x0, x1} = xRange([{pts, color}]);
    const [, y1] = extent([{pts, color}], 'y', 0, 0.001);
    return pts
      .map((p, i) => {
        const x = 2 + ((p.x - x0) / (x1 - x0)) * (width - 4);
        const y = height - 2 - (Math.max(0, p.y) / y1) * (height - 4);
        return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join('');
  }, [pts, width, height, color]);
  return (
    <Svg width={width} height={height}>
      <Path d={d} stroke={color} strokeWidth={2} strokeLinejoin="round" fill="none" />
    </Svg>
  );
});
