import React, {useEffect, useRef} from 'react';
import {Animated, Easing, Pressable, ScrollView, StyleSheet, useWindowDimensions, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useT} from '../i18n';
import {OnGround, T} from './kit';
import {closePicker, PickerSpec} from './nav';
import {GUTTER, useTheme} from './theme';

export function Picker({spec}: {spec: PickerSpec}) {
  const g = useTheme();
  const t = useT();
  const inset = useSafeAreaInsets();
  const {height} = useWindowDimensions();
  const slide = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(slide, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [slide]);
  return (
    <OnGround value={g}>
      <View style={styles.over} accessibilityViewIsModal>
        <Animated.View style={[StyleSheet.absoluteFill, styles.shade, {opacity: slide}]}>
          <Pressable
            style={styles.fill}
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            onPress={closePicker}
          />
        </Animated.View>
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: g.panel,
              paddingBottom: inset.bottom,
              maxHeight: height - inset.top - 40,
              transform: [{translateY: slide.interpolate({inputRange: [0, 1], outputRange: [220, 0]})}],
            },
          ]}>
          <T v="head" accessibilityRole="header" style={styles.pad}>
            {spec.title}
          </T>
          {spec.text ? (
            <T soft style={styles.pad}>
              {spec.text}
            </T>
          ) : null}
          <ScrollView style={styles.list} bounces={false}>
            {spec.options.map(o => {
              const on = o.value === spec.value;
              return (
                <Pressable
                  key={String(o.value)}
                  accessibilityRole="radio"
                  accessibilityState={{checked: on}}
                  onPress={() => {
                    closePicker();
                    spec.onPick(o.value as never);
                  }}
                  style={({pressed}) => [styles.option, {borderColor: g.line}, pressed && styles.pressed]}>
                  <View style={[styles.radio, {borderColor: on ? g.ink : g.edge}]}>
                    {on ? <View style={[styles.dot, {backgroundColor: g.ink}]} /> : null}
                  </View>
                  <T v={on ? 'strong' : 'row'} style={styles.fill}>
                    {o.label}
                  </T>
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </OnGround>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  over: {...StyleSheet.absoluteFill, justifyContent: 'flex-end'},
  shade: {backgroundColor: 'rgba(0,20,34,0.62)'},
  sheet: {borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 20},
  pad: {paddingHorizontal: GUTTER + 4, marginBottom: 6},
  list: {marginTop: 6, flexGrow: 0},
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: GUTTER + 4,
    borderTopWidth: 1,
  },
  radio: {width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center'},
  dot: {width: 12, height: 12, borderRadius: 6},
  pressed: {opacity: 0.6},
});
