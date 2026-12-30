import React, {useEffect, useState} from 'react';
import {Appearance, AppState, BackHandler, Pressable, StatusBar, StyleSheet, View} from 'react-native';
import {SafeAreaProvider, useSafeAreaInsets} from 'react-native-safe-area-context';
import {useT} from './src/i18n';
import {ArmSheet} from './src/screens/ArmSheet';
import {BenchScreen} from './src/screens/BenchScreen';
import {isLive, LiveScreen} from './src/screens/LiveScreen';
import {PadScreen} from './src/screens/PadScreen';
import {RocketScreen} from './src/screens/RocketScreen';
import {RunDetail} from './src/screens/RunDetail';
import {RunsScreen} from './src/screens/RunsScreen';
import {ConsoleSheet, SettingsSheet} from './src/screens/SettingsSheet';
import {app, cancelCountdown} from './src/session/controller';
import {useStore} from './src/session/store';
import {loadRuns} from './src/storage/runs';
import {loadSettings} from './src/storage/settings';
import {Icon, IconName} from './src/ui/Icon';
import {T} from './src/ui/kit';
import {closePicker, goBack, goTab, nav, Sheet, Tab} from './src/ui/nav';
import {Picker} from './src/ui/Picker';
import {themes, useTheme} from './src/ui/theme';

const TABS: {tab: Tab; icon: IconName; label: 'tabBench' | 'tabRuns' | 'tabPad' | 'tabRocket'}[] = [
  {tab: 'bench', icon: 'bench', label: 'tabBench'},
  {tab: 'runs', icon: 'runs', label: 'tabRuns'},
  {tab: 'pad', icon: 'pad', label: 'tabPad'},
  {tab: 'rocket', icon: 'rocket', label: 'tabRocket'},
];

export default function App() {
  // Hasta leer los ajustes queda el fondo azul nativo: así no parpadea el otro tema ni el otro idioma.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    loadSettings().finally(() => setReady(true));
    loadRuns();
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      const s = app.get();
      // Con algo activo, "atrás" no puede sacar de la vista el botón de abortar.
      if (s.countdownEnds !== null) {
        cancelCountdown();
        return true;
      }
      return isLive(s) || goBack();
    });
    const state = AppState.addEventListener('change', next => {
      if (next !== 'active') {
        cancelCountdown();
      }
    });
    return () => {
      back.remove();
      state.remove();
    };
  }, []);
  return <SafeAreaProvider>{ready ? <Shell /> : null}</SafeAreaProvider>;
}

function Shell() {
  const liveNow = useStore(app, isLive);
  const tab = useStore(nav, s => s.tab);
  const sheets = useStore(nav, s => s.sheets);
  const top = sheets[sheets.length - 1];
  const picker = useStore(nav, s => s.picker);
  const light = useTheme() === themes.light && !liveNow;
  useEffect(() => {
    // Botones de navegación, teclado y diálogos del sistema a juego con lo que hay debajo.
    Appearance.setColorScheme(light ? 'light' : 'dark');
  }, [light]);
  useEffect(() => {
    if (liveNow) {
      closePicker();
    }
  }, [liveNow]);
  return (
    <View style={styles.fill}>
      <StatusBar barStyle="light-content" />
      {liveNow ? (
        <LiveScreen />
      ) : top ? (
        <SheetView sheet={top} />
      ) : (
        <>
          <View style={styles.fill}>
            {tab === 'bench' ? <BenchScreen /> : null}
            {tab === 'runs' ? <RunsScreen /> : null}
            {tab === 'pad' ? <PadScreen /> : null}
            {tab === 'rocket' ? <RocketScreen /> : null}
          </View>
          <TabBar tab={tab} />
        </>
      )}
      {picker && !liveNow ? <Picker spec={picker} /> : null}
    </View>
  );
}

function SheetView({sheet}: {sheet: Sheet}) {
  switch (sheet.name) {
    case 'arm':
      return <ArmSheet />;
    case 'settings':
      return <SettingsSheet />;
    case 'console':
      return <ConsoleSheet />;
    case 'run':
      return <RunDetail key={sheet.id} id={sheet.id} />;
  }
}

function TabBar({tab}: {tab: Tab}) {
  const t = useT();
  const inset = useSafeAreaInsets();
  const g = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.tabs, {backgroundColor: g.foot, borderColor: g.line, paddingBottom: inset.bottom}]}>
      {TABS.map(x => {
        const on = x.tab === tab;
        return (
          <Pressable
            key={x.tab}
            accessibilityRole="tab"
            accessibilityState={{selected: on}}
            onPress={() => goTab(x.tab)}
            style={styles.tab}>
            <View style={[styles.mark, on && {backgroundColor: g.mark}]} />
            <Icon name={x.icon} color={on ? g.ink : g.soft} />
            <T v={on ? 'label' : 'small'} color={on ? g.ink : g.soft} numberOfLines={1} maxFontSizeMultiplier={1.1}>
              {t(x.label)}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  tabs: {flexDirection: 'row', borderTopWidth: 1},
  tab: {flex: 1, alignItems: 'center', gap: 2, paddingBottom: 7, minHeight: 60},
  mark: {height: 3, alignSelf: 'stretch', marginBottom: 6},
});
