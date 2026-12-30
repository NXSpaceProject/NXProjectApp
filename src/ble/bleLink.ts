import {PermissionsAndroid, Platform} from 'react-native';
import {BleManager, Characteristic, Device, State} from 'react-native-ble-plx';
import {Link} from '../session/link';

export type BleIssue =
  | 'unsupported'
  | 'bluetoothOff'
  | 'permission'
  | 'permissionBlocked'
  | 'connectFailed'
  | 'noSerial';

export class BleError extends Error {
  constructor(readonly issue: BleIssue) {
    super(issue);
  }
}

export interface FoundDevice {
  id: string;
  name: string;
  rssi: number | null;
  /** Parece un módulo serie BLE como el BT05. */
  known: boolean;
}

// Un solo BleManager para toda la app: la versión vieja creaba uno por pestaña.
let manager: BleManager | null = null;
const ble = (): BleManager => (manager ??= new BleManager());

/** Servicio y característica serie del HM-10 y sus clones (BT05, AT-09, MLT-BT05). */
const SERIAL_SERVICE = /^0000ffe0-/i;
const SERIAL_CHAR = /^0000ffe1-/i;
const SERIAL_NAME = /^(BT-?05|HM-?1\d|HMSoft|MLT-BT05|AT-?09|CC41|NX)/i;

async function askPermission(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  const P = PermissionsAndroid.PERMISSIONS;
  // Desde Android 12 hay permisos propios de Bluetooth; antes se pedía ubicación.
  const wanted =
    Number(Platform.Version) >= 31
      ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT]
      : [P.ACCESS_FINE_LOCATION];
  const got = Object.values(await PermissionsAndroid.requestMultiple(wanted));
  if (got.some(r => r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) {
    throw new BleError('permissionBlocked');
  }
  if (got.some(r => r !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new BleError('permission');
  }
}

async function waitPoweredOn(): Promise<void> {
  const state = await new Promise<State>(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    const sub = ble().onStateChange(s => {
      if (s !== State.Unknown && s !== State.Resetting) {
        clearTimeout(timer);
        // La suscripción puede avisar antes de que exista `sub`.
        setTimeout(() => sub.remove(), 0);
        resolve(s);
      }
    }, true);
    timer = setTimeout(() => {
      sub.remove();
      resolve(State.Unknown);
    }, 3000);
  });
  if (state === State.Unsupported) {
    throw new BleError('unsupported');
  }
  if (state === State.Unauthorized) {
    throw new BleError('permission');
  }
  if (state !== State.PoweredOn) {
    throw new BleError('bluetoothOff');
  }
}

export async function prepareBle(): Promise<void> {
  await askPermission();
  await waitPoweredOn();
}

/** Busca hasta que se llame a la función devuelta. */
export function scan(onFound: (d: FoundDevice) => void, onError: () => void): () => void {
  ble()
    .startDeviceScan(null, {allowDuplicates: false}, (error, d) => {
      if (error || !d) {
        onError();
        return;
      }
      const name = d.name ?? d.localName ?? '';
      const serial = (d.serviceUUIDs ?? []).some(u => SERIAL_SERVICE.test(u));
      if (name || serial) {
        onFound({
          id: d.id,
          name: name || 'BLE',
          rssi: d.rssi,
          known: serial || SERIAL_NAME.test(name),
        });
      }
    })
    .catch(onError);
  return () => {
    ble()
      .stopDeviceScan()
      .catch(() => {});
  };
}

async function findSerial(device: Device): Promise<Characteristic | null> {
  let fallback: Characteristic | null = null;
  for (const service of await device.services()) {
    for (const c of await service.characteristics()) {
      if (!c.isNotifiable || !(c.isWritableWithoutResponse || c.isWritableWithResponse)) {
        continue;
      }
      if (SERIAL_CHAR.test(c.uuid)) {
        return c;
      }
      fallback ??= c;
    }
  }
  return fallback;
}

export async function openBle(id: string, name: string): Promise<Link> {
  let device: Device;
  try {
    device = await ble().connectToDevice(id, {timeout: 8000});
    await device.discoverAllServicesAndCharacteristics();
  } catch {
    ble()
      .cancelDeviceConnection(id)
      .catch(() => {});
    throw new BleError('connectFailed');
  }
  const serial = await findSerial(device).catch(() => null);
  if (!serial) {
    ble()
      .cancelDeviceConnection(id)
      .catch(() => {});
    throw new BleError('noSerial');
  }

  let open = true;
  const link: Link = {
    id,
    name,
    onData: () => {},
    onClosed: () => {},
    write: async data => {
      if (!open) {
        throw new Error('closed');
      }
      const value = btoa(data);
      await (serial.isWritableWithoutResponse
        ? serial.writeWithoutResponse(value)
        : serial.writeWithResponse(value));
    },
    close: async () => {
      if (open) {
        await ble()
          .cancelDeviceConnection(id)
          .catch(() => {});
        finish();
      }
    },
  };
  const lost = ble().onDeviceDisconnected(id, () => finish());
  const notes = serial.monitor((error, c) => {
    if (!error && c?.value) {
      link.onData(atob(c.value));
    }
  });
  const finish = () => {
    if (open) {
      open = false;
      notes.remove();
      lost.remove();
      link.onClosed();
    }
  };
  return link;
}
