import React, {Children, createContext, ReactNode, useContext, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextProps,
  TextStyle,
  Vibration,
  View,
  ViewStyle,
} from 'react-native';
import {Icon, IconName} from './Icon';
import {band, C, F, Ground, GUTTER, RADIUS} from './theme';

const GroundContext = createContext<Ground>(band);
export const useGround = (): Ground => useContext(GroundContext);
export const OnGround = GroundContext.Provider;

// ── Texto ────────────────────────────────────────────────────────────────────

const type = StyleSheet.create({
  state: {fontFamily: F.display, fontSize: 46, lineHeight: 54},
  alarm: {fontFamily: F.display, fontSize: 56, lineHeight: 64},
  title: {fontFamily: F.heavy, fontSize: 40, lineHeight: 46},
  head: {fontFamily: F.semi, fontSize: 20, lineHeight: 27},
  row: {fontFamily: F.medium, fontSize: 17, lineHeight: 23},
  strong: {fontFamily: F.semi, fontSize: 17, lineHeight: 23},
  body: {fontFamily: F.regular, fontSize: 16, lineHeight: 22},
  label: {fontFamily: F.semi, fontSize: 15, lineHeight: 20},
  small: {fontFamily: F.regular, fontSize: 14, lineHeight: 19},
});
const FIXED = ['state', 'alarm', 'title'];

interface TProps extends TextProps {
  v?: keyof typeof type;
  soft?: boolean;
  color?: string;
}

export function T({v = 'body', soft, color, style, ...rest}: TProps) {
  const g = useGround();
  return (
    <Text
      maxFontSizeMultiplier={FIXED.includes(v) ? 1.1 : 1.35}
      {...rest}
      style={[type[v], {color: color ?? (soft ? g.soft : g.ink)}, style]}
    />
  );
}

/**
 * Lectura numérica con celdas de ancho fijo. Saira no trae cifras tabulares y un
 * número que cambia varias veces por segundo bailaría de lugar.
 */
export function Digits({
  value,
  size,
  unit,
  color,
  style,
}: {
  value: string;
  size: number;
  unit?: string;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const g = useGround();
  const ink = color ?? g.ink;
  const glyph: TextStyle = {
    fontFamily: F.heavy,
    fontSize: size,
    lineHeight: size,
    height: size,
    color: ink,
    textAlign: 'center',
    includeFontPadding: false,
  };
  return (
    <View
      accessible
      accessibilityLabel={`${value} ${unit ?? ''}`}
      style={[styles.digits, style]}>
      {[...value].map((c, i) => (
        <Text
          key={i}
          allowFontScaling={false}
          style={[glyph, {width: size * (/\d/.test(c) ? 0.42 : /[.,:]/.test(c) ? 0.2 : 0.34)}]}>
          {c}
        </Text>
      ))}
      {unit && value !== '–' ? (
        <Text
          allowFontScaling={false}
          style={[styles.unit, {fontSize: Math.max(16, size * 0.34), color: ink}]}>
          {unit}
        </Text>
      ) : null}
    </View>
  );
}

// ── Botones ──────────────────────────────────────────────────────────────────

export function Btn({
  label,
  onPress,
  kind = 'solid',
  icon,
  disabled,
  busy,
  tall,
  huge,
  style,
}: {
  label: string;
  onPress: () => void;
  /** solid: acción principal. danger: lleva a encender o aborta. line: secundaria. */
  kind?: 'solid' | 'danger' | 'line';
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  tall?: boolean;
  /** Solo para abortar: se tiene que acertar sin mirar. */
  huge?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const g = useGround();
  const bg = kind === 'line' ? 'transparent' : kind === 'danger' ? C.red : g.solid;
  const fg = kind === 'line' ? g.ink : kind === 'danger' ? C.white : g.onSolid;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{disabled: !!disabled, busy: !!busy}}
      disabled={disabled || busy}
      onPress={onPress}
      style={({pressed}) => [
        styles.btn,
        tall && styles.btnTall,
        huge && styles.btnHuge,
        {backgroundColor: bg, borderColor: kind === 'line' ? g.edge : bg},
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}>
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : icon ? (
        <Icon name={icon} color={fg} size={22} />
      ) : null}
      <Text
        maxFontSizeMultiplier={1.2}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={[styles.btnText, tall && styles.btnTextTall, huge && styles.btnTextHuge, {color: fg}]}>
        {label}
      </Text>
    </Pressable>
  );
}

const HOLD_MS = 1500;

/** Hay que mantenerlo apretado: un roce no puede iniciar un encendido. */
export function HoldBtn({
  label,
  holding,
  onDone,
  disabled,
  kind = 'danger',
}: {
  label: string;
  holding: string;
  onDone: () => void;
  disabled?: boolean;
  kind?: 'danger' | 'line';
}) {
  const g = useGround();
  const fill = useRef(new Animated.Value(0)).current;
  const [down, setDown] = useState(false);
  const start = () => {
    setDown(true);
    Vibration.vibrate(30);
    Animated.timing(fill, {
      toValue: 1,
      duration: HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(({finished}) => {
      if (finished) {
        Vibration.vibrate(120);
        reset();
        onDone();
      }
    });
  };
  const reset = () => {
    setDown(false);
    fill.stopAnimation();
    fill.setValue(0);
  };
  useEffect(() => {
    if (disabled) {
      fill.stopAnimation();
      fill.setValue(0);
      setDown(false);
    }
  }, [disabled, fill]);
  const danger = kind === 'danger';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={holding}
      accessibilityState={{disabled: !!disabled}}
      disabled={disabled}
      onPressIn={start}
      onPressOut={reset}
      style={[
        styles.btn,
        danger && styles.btnTall,
        styles.hold,
        {backgroundColor: danger ? C.red : 'transparent', borderColor: danger ? C.red : g.edge},
        disabled && {backgroundColor: g.panel, borderColor: g.line},
      ]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.holdFill,
          {backgroundColor: danger ? C.redDeep : g.line, transform: [{scaleX: fill}]},
        ]}
      />
      <Text
        maxFontSizeMultiplier={1.2}
        numberOfLines={1}
        style={[styles.btnText, danger && styles.btnTextTall, {color: disabled ? g.soft : danger ? C.white : g.ink}]}>
        {down ? holding : label}
      </Text>
    </Pressable>
  );
}

export function IconBtn({name, label, onPress}: {name: IconName; label: string; onPress: () => void}) {
  const g = useGround();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({pressed}) => [styles.iconBtn, pressed && styles.pressed]}>
      <Icon name={name} color={g.ink} size={24} />
    </Pressable>
  );
}

// ── Grupos y filas ───────────────────────────────────────────────────────────

/** Filas relacionadas. El texto de ayuda va debajo del grupo, nunca entre dos filas. */
export function Group({
  title,
  right,
  note,
  children,
}: {
  title?: string;
  right?: string;
  note?: string;
  children: ReactNode;
}) {
  const g = useGround();
  return (
    <View>
      {title ? (
        <View style={styles.groupHead}>
          <T v="label" soft style={styles.flex} accessibilityRole="header">
            {title}
          </T>
          {right ? (
            <T v="label" soft>
              {right}
            </T>
          ) : null}
        </View>
      ) : null}
      <View style={[styles.group, {backgroundColor: g.panel, borderColor: g.line}]}>
        {Children.toArray(children).map((c, i) => (
          <View key={i} style={i ? [styles.divided, {borderColor: g.line}] : null}>
            {c}
          </View>
        ))}
      </View>
      {note ? (
        <T v="small" soft style={styles.note}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

/** Nombre a la izquierda y valor a la derecha. Con onPress lleva flecha. */
export function Row({
  label,
  sub,
  value,
  onPress,
  alert,
  disabled,
}: {
  label: string;
  sub?: string;
  value?: string;
  onPress?: () => void;
  /** Acción que corta o borra algo. */
  alert?: boolean;
  disabled?: boolean;
}) {
  const g = useGround();
  const body = (
    <>
      <View style={styles.flex}>
        <T v="row" color={alert ? g.accent : undefined}>
          {label}
        </T>
        {sub ? (
          <T v="small" soft>
            {sub}
          </T>
        ) : null}
      </View>
      {value ? (
        <T v={onPress ? 'body' : 'strong'} soft={!!onPress} style={styles.value}>
          {value}
        </T>
      ) : null}
      {onPress && !disabled && !alert ? (
        <View style={styles.chevron}>
          <Icon name="next" color={g.soft} size={20} />
        </View>
      ) : null}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, value, sub].filter(Boolean).join(', ')}
      accessibilityState={{disabled: !!disabled}}
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  ) : (
    <View accessible style={styles.row}>
      {body}
    </View>
  );
}

/** Condición cumplida o pendiente. Se lee por forma y texto, no solo por color. */
export function Check({
  ok,
  label,
  detail,
  onPress,
}: {
  ok: boolean;
  label: string;
  detail?: string;
  onPress?: () => void;
}) {
  const g = useGround();
  const body = (
    <>
      <View
        style={[
          onPress ? styles.box : styles.dot,
          {borderColor: ok ? g.ink : onPress ? g.edge : g.accent, backgroundColor: ok ? g.ink : 'transparent'},
        ]}>
        {ok ? <Icon name="check" color={g.panel} size={16} strokeWidth={3} /> : null}
      </View>
      <T v="row" style={styles.flex}>
        {label}
      </T>
      {detail ? (
        <T v={ok ? 'body' : 'label'} color={ok ? g.soft : g.accent}>
          {detail}
        </T>
      ) : null}
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{checked: ok}}
      onPress={onPress}
      style={({pressed}) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  ) : (
    <View accessible style={styles.row}>
      {body}
    </View>
  );
}

export function Field({
  label,
  value,
  onChange,
  onBlur,
  numeric,
  unit,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  numeric?: boolean;
  unit?: string;
  placeholder?: string;
}) {
  const g = useGround();
  return (
    <View style={styles.row}>
      <T v="row">{label}</T>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        onBlur={onBlur}
        inputMode={numeric ? 'decimal' : 'text'}
        placeholder={placeholder}
        placeholderTextColor={g.soft}
        maxFontSizeMultiplier={1.35}
        style={[styles.input, {color: g.ink}]}
      />
      {unit ? <T soft>{unit}</T> : null}
    </View>
  );
}

/** Acepta coma o punto. Vacío o inválido = sin dato. */
export const parseNumber = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
};

export function useNow(everyMs: number, active = true): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) {
      return;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs, active]);
  return now;
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  digits: {flexDirection: 'row', alignItems: 'flex-end'},
  unit: {fontFamily: F.semi, marginLeft: 6, includeFontPadding: false},
  btn: {
    minHeight: 56,
    borderRadius: RADIUS,
    borderWidth: 1.5,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  btnTall: {minHeight: 72},
  btnHuge: {minHeight: 132},
  btnText: {fontFamily: F.semi, fontSize: 18, flexShrink: 1},
  btnTextTall: {fontFamily: F.heavy, fontSize: 28, includeFontPadding: false},
  btnTextHuge: {fontFamily: F.heavy, fontSize: 56, letterSpacing: 1, includeFontPadding: false},
  pressed: {opacity: 0.7},
  disabled: {opacity: 0.4},
  hold: {overflow: 'hidden'},
  holdFill: {transformOrigin: 'left'},
  iconBtn: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  groupHead: {flexDirection: 'row', gap: 12, paddingHorizontal: 2, paddingBottom: 7},
  group: {borderWidth: 1, borderRadius: RADIUS, overflow: 'hidden'},
  divided: {borderTopWidth: 1},
  note: {paddingHorizontal: 2, paddingTop: 7},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingVertical: 8,
    paddingHorizontal: GUTTER,
  },
  value: {flexShrink: 1, textAlign: 'right'},
  chevron: {marginRight: -6, marginLeft: -4},
  box: {width: 26, height: 26, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center'},
  dot: {width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center'},
  input: {
    flex: 1,
    fontFamily: F.semi,
    fontSize: 17,
    textAlign: 'right',
    paddingVertical: 6,
    paddingHorizontal: 0,
  },
});
