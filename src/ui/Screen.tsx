import React, {ReactNode} from 'react';
import {Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useT} from '../i18n';
import {IconBtn, OnGround, T} from './kit';
import {closeSheet, openSheet} from './nav';
import {band, GUTTER, useTheme} from './theme';

/** Armazón común: franja azul con el estado, contenido en grupos y zona de acción fija abajo. */
export function Screen({
  title,
  sheet,
  right,
  state,
  footer,
  children,
}: {
  title: string;
  /** Pantalla apilada: muestra "volver" en lugar del parche. */
  sheet?: boolean;
  right?: ReactNode;
  /** Lo más importante de la pantalla, dentro de la franja. */
  state?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const inset = useSafeAreaInsets();
  const t = useT();
  const g = useTheme();
  const under = sheet ? inset.bottom : 0;
  return (
    <OnGround value={g}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.fill, {backgroundColor: g.bg}]}>
        <OnGround value={band}>
          <View style={{backgroundColor: band.bg, paddingTop: inset.top}}>
            <View style={[styles.header, sheet && styles.headerSheet]}>
              {sheet ? (
                <IconBtn name="back" label={t('back')} onPress={closeSheet} />
              ) : (
                <Image source={require('../../assets/patch.png')} style={styles.patch} />
              )}
              <T v="head" numberOfLines={1} style={styles.fill} accessibilityRole="header">
                {title}
              </T>
              {right}
              {sheet ? null : (
                <IconBtn name="settings" label={t('settings')} onPress={() => openSheet({name: 'settings'})} />
              )}
            </View>
            {state ? <View style={styles.state}>{state}</View> : null}
          </View>
        </OnGround>
        <ScrollView
          style={styles.fill}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? (
          <View
            style={[
              styles.footer,
              {backgroundColor: g.foot, borderColor: g.line, paddingBottom: styles.footer.paddingTop + under},
            ]}>
            {footer}
          </View>
        ) : (
          <View style={{height: under}} />
        )}
      </KeyboardAvoidingView>
    </OnGround>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingLeft: GUTTER,
    paddingRight: 4,
  },
  headerSheet: {paddingLeft: 4, gap: 4},
  patch: {width: 42, height: 42},
  state: {paddingHorizontal: GUTTER, paddingTop: 2, paddingBottom: 18},
  content: {padding: GUTTER, gap: 18},
  footer: {paddingHorizontal: GUTTER, paddingTop: 11, gap: 10, borderTopWidth: 1},
});
