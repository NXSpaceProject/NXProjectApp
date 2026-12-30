/**
 * Los dos equipos NX comparten nombre BLE (BT05) y el prefijo `NX+`, pero NO el
 * significado de los estados ni la forma de leer los comandos.
 */
export type DeviceKind = 'bench' | 'flight';

/** Estados de StaticFire.ino */
export const Bench = {
  CHECKING: 0,
  READY: 1,
  CHECK_ENGINE: 2,
  STARTUP: 3,
  IGNITION: 4,
  BURNING: 5,
  ENDED: 6,
  ABORTED: 7,
  SHUTDOWN: 8,
  ERROR: 9,
  SD_ERROR: 10,
} as const;

/** Estados de FlightComputer-V0.1.1.ino */
export const Flight = {
  CHECKING: 0,
  READY: 1,
  CHECK_ENGINE: 2,
  STARTUP: 3,
  LIFTOFF: 4,
  ASCENDING: 5,
  DESCENDING: 6,
  LANDED: 7,
  ABORTED: 8,
  SHUTDOWN: 9,
  ERROR: 10,
} as const;

/** Comandos de Common.cpp, sin tocar. */
export const Cmd = {
  STATE: 'NX+STATE',
  LOGS: 'NX+LOGS',
  CELL: 'NX+CEL',
  TARE: 'NX+TAR',
  REBOOT: `NX+SS=${Bench.CHECKING}`,
  FIRE: `NX+SS=${Bench.STARTUP}`,
  ABORT: `NX+SS=${Bench.ABORTED}`,
  GET_RATE: 'NX+RRT',
  setRate: (high: boolean) => `NX+SR=${high ? 1 : 0}`,
} as const;

/** El firmware pasa de IGNITION a BURNING, y apaga el pin, al leer esto en la celda. */
export const THRUST_DETECT_GRAMS = 10;

/**
 * Rango de la celda en reposo para habilitar el encendido. La app vieja aceptaba
 * ±50 g, pero con +10 g el firmware cree que ya hay empuje y corta el encendedor
 * a los pocos milisegundos. Por arriba se deja margen; por abajo se respeta el -50.
 */
export const CELL_SAFE_MIN = -50;
export const CELL_SAFE_MAX = 5;

export const cellIsSafe = (g: number): boolean => g > CELL_SAFE_MIN && g <= CELL_SAFE_MAX;
