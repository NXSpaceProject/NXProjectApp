import React, {useState} from 'react';
import {Key, useNum, useT} from '../i18n';
import {app, startCountdown} from '../session/controller';
import {Bench, cellIsSafe} from '../protocol/devices';
import {useStore} from '../session/store';
import {settingsStore} from '../storage/settings';
import {Check, Field, Group, HoldBtn, parseNumber} from '../ui/kit';
import {closeSheet} from '../ui/nav';
import {Screen} from '../ui/Screen';

const ITEMS: Key[] = ['chk1', 'chk2', 'chk3', 'chk4'];

/** Se tilda de cero en cada ensayo: una lista recordada no verifica nada. */
export function ArmSheet() {
  const t = useT();
  const num = useNum();
  const [done, setDone] = useState<Key[]>([]);
  const last = settingsStore.get().motor;
  const [name, setName] = useState(last.name);
  const [prop, setProp] = useState(last.propellantG ? String(last.propellantG) : '');
  const ready = useStore(
    app,
    s =>
      s.phase === 'online' &&
      s.bench.device === Bench.READY &&
      s.bench.responding &&
      !!s.bench.cell &&
      cellIsSafe(s.bench.cell.grams),
  );
  const cell = useStore(app, s => s.bench.cell);
  const cellOk = !!cell && cellIsSafe(cell.grams);
  const complete = done.length === ITEMS.length;

  const go = () => {
    closeSheet();
    startCountdown({...last, name: name.trim(), propellantG: parseNumber(prop)});
  };
  return (
    <Screen
      sheet
      title={t('armTitle')}
      footer={
        <HoldBtn
          label={complete ? t('hold') : t('holdOff')}
          holding={t('holding')}
          disabled={!complete || !ready}
          onDone={go}
        />
      }>
      <Group
        title={t('before')}
        right={complete ? t('listDone') : t('listLeft', {n: ITEMS.length - done.length})}>
        {ITEMS.map(k => (
          <Check
            key={k}
            ok={done.includes(k)}
            label={t(k)}
            onPress={() => setDone(done.includes(k) ? done.filter(x => x !== k) : [...done, k])}
          />
        ))}
      </Group>
      <Group title={t('cell')}>
        <Check
          ok={cellOk}
          label={t('lockCell')}
          detail={cellOk ? `${num(cell.grams, 1)} g` : cell ? t('cellHigh') : t('cellNoReading')}
        />
      </Group>
      <Group title={t('motor')}>
        <Field label={t('motorName')} value={name} onChange={setName} placeholder={t('motorNameHint')} />
        <Field label={t('propellant')} value={prop} onChange={setProp} numeric unit="g" placeholder="0" />
      </Group>
    </Screen>
  );
}
