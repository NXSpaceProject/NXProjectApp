/** Un canal serie ya conectado: BLE real o simulador. */
export interface Link {
  readonly id: string;
  readonly name: string;
  write(data: string): Promise<void>;
  close(): Promise<void>;
  /** Se asignan una sola vez, antes de usar el enlace. */
  onData: (data: string) => void;
  onClosed: () => void;
}

export type Direction = 'tx' | 'rx' | 'info';
export type Trace = (dir: Direction, text: string) => void;
