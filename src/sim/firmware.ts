/**
 * Réplica del comportamiento serie de los dos firmwares NX, con sus defectos incluidos.
 * La usan los tests y el modo demo. `__tests__/conformance` la compara contra trazas
 * del firmware StaticFire real compilado en PC.
 */
export interface SimDevice {
  /** Bytes que escribe la app. */
  rx(data: string): void;
  /** Avanza el reloj del equipo. */
  tick(ms: number): void;
  setConnected(on: boolean): void;
  onTx: (data: string) => void;
}

const f2 = (n: number): string => (Number.isNaN(n) ? 'nan' : n.toFixed(2));

export class BenchFirmware implements SimDevice {
  /** 500 ms en el firmware 1.1, 100 ms en el 1.2. */
  broadcastMs = 500;

  onTx: (data: string) => void = () => {};
  /** Fuerza cruda sobre la celda en gramos, sin tara. */
  load: () => number = () => 0;
  onIgnitionPin: (high: boolean) => void = () => {};

  now = 0;
  state = 1;
  pin = false;
  rateHigh = true;
  connected = false;

  private tareOffset = 0;
  private rxBuf: string[] = [];
  private command = '';
  private commandBuffer = '';
  private values = '';
  private fireStart = 0;
  private fireStopped = 0;
  private lastBroadcast = 0;
  private busyUntil = 0;
  private booting = false;

  get cell(): number {
    return this.load() - this.tareOffset;
  }

  setConnected(on: boolean): void {
    this.connected = on;
  }

  rx(data: string): void {
    this.rxBuf.push(...data);
  }

  tick(ms: number): void {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += 5;
      if (this.now >= this.busyUntil) {
        this.loop();
      }
    }
  }

  private setPin(high: boolean): void {
    if (this.pin !== high) {
      this.pin = high;
      this.onIgnitionPin(high);
    }
  }

  private send(s: string): void {
    if (this.connected) {
      this.onTx(s);
    }
  }

  private changeState(s: number): void {
    this.state = s;
    this.broadcastState();
  }

  private broadcastState(): void {
    if (this.state !== 3) {
      this.send(`NX+STATE=${this.state}`);
    }
  }

  /** Igual que Bluetooth::receive(): algunos comandos salen antes del `\n`. */
  private receive(): boolean {
    if (!this.connected) {
      return false;
    }
    while (this.rxBuf.length) {
      this.command += this.rxBuf.shift();
      if (this.command.endsWith('\n')) {
        this.commandBuffer = this.command.substring(0, 6);
        this.values = this.command.substring(6);
        this.command = '';
        return true;
      }
      if (['NX+STATE', 'NX+SR=', 'NX+RRT', 'NL='].includes(this.command)) {
        return true;
      }
    }
    return false;
  }

  private loop(): void {
    if (this.receive()) {
      if (this.command === 'NX+STATE') {
        this.command = '';
        this.broadcastState();
      }
      // commandBuffer no se limpia nunca: acá se re-ejecuta el último comando.
      const c = this.commandBuffer;
      const v = parseInt(this.values, 10) || 0;
      if (c === 'NX+CEL') {
        this.send(`C=${f2(this.cell)}`);
      }
      if (c === 'NX+SS=') {
        if (v === 0) {
          this.changeState(0);
        } else if (v === 3) {
          this.changeState(3);
        } else if (v === 7) {
          this.setPin(false);
          this.changeState(7);
        }
      }
      if (c === 'NX+TAR') {
        this.tareOffset = this.load();
      }
      if (c === 'NX+SR=') {
        this.rateHigh = v !== 0;
      }
      if (c === 'NX+RRT') {
        this.send(`NX+RAT=${this.rateHigh ? 1 : 0}`);
      }
    }
    if (this.connected && this.state === 5 && this.now - this.lastBroadcast >= this.broadcastMs) {
      this.send(`N+W=${f2((this.now - this.fireStart) / 1000)},${f2(this.cell)}`);
      this.lastBroadcast = this.now;
    }
    this.machine();
  }

  private machine(): void {
    switch (this.state) {
      case 0:
        this.setPin(false);
        if (!this.booting) {
          // init() vuelve a tarar y bloquea ~1,7 s antes de anunciar READY.
          this.booting = true;
          this.tareOffset = this.load();
          this.busyUntil = this.now + 1700;
        } else {
          this.booting = false;
          this.changeState(1);
        }
        break;
      case 3:
        this.fireStart = this.now;
        this.setPin(true);
        this.changeState(4);
        break;
      case 4:
        if (this.cell >= 10) {
          this.setPin(false);
          this.fireStopped = 0;
          this.changeState(5);
        }
        break;
      case 5:
        if (this.cell <= 10 && this.fireStopped === 0) {
          this.fireStopped = this.now;
        }
        if (this.fireStopped >= 1 && this.now - this.fireStopped >= 1000) {
          this.changeState(6);
        }
        break;
    }
  }
}

export class FlightFirmware implements SimDevice {
  onTx: (data: string) => void = () => {};
  accel: () => [number, number, number] = () => [0.12, 9.79, 0.31];
  now = 0;
  state = 1;
  connected = false;
  /** Solo se vacía con una coincidencia exacta: un `\n` lo bloquea para siempre. */
  command = '';
  private rxBuf: string[] = [];
  private lastBroadcast = 0;

  setConnected(on: boolean): void {
    this.connected = on;
  }

  rx(data: string): void {
    this.rxBuf.push(...data);
  }

  setState(s: number): void {
    this.state = s;
    this.send(`NX+STATE=${s}`);
  }

  private send(s: string): void {
    if (this.connected) {
      this.onTx(s);
    }
  }

  tick(ms: number): void {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += 5;
      while (this.rxBuf.length) {
        this.command += this.rxBuf.shift();
        if (this.command === 'NX+STATE') {
          this.command = '';
          this.send(`NX+STATE=${this.state}`);
          break;
        }
        if (this.command === 'NX+LOGS') {
          this.command = '';
          this.send('NX+LOGS=');
          break;
        }
      }
      if (this.connected && this.now - this.lastBroadcast >= 1000) {
        this.send(`N+A=${this.accel().map(f2).join(',')}`);
        this.lastBroadcast = this.now;
      }
    }
  }
}
