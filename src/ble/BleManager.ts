import { Platform } from 'react-native';
import { DeviceLink } from '../device/DeviceLink';
import { bleLog } from './bleLog';
import { MockBle } from '../mock/MockBle';
import { createRealBle, realBleAvailable } from './loadRealBle';
import {
  BleUserError,
  type BleTransport,
  type BtState,
  type ConnectedDevice,
  type ScannedDevice,
} from './types';

export type ConnectionStatus = 'disconnected' | 'connected' | 'lost';

export interface BleSnapshot {
  /** False in Expo Go and on web: mock mode is forced on. */
  nativeAvailable: boolean;
  mockMode: boolean;
  btState: BtState;
  device: ConnectedDevice | null;
  connection: ConnectionStatus;
}

const SETTLE_TIMEOUT_MS = 15000; // long enough for the iOS permission prompt

export function messageForState(state: BtState): string {
  switch (state) {
    case 'poweredOff':
      return 'Bluetooth is off. Turn on Bluetooth, then scan again.';
    case 'unauthorized':
      return Platform.OS === 'ios'
        ? 'Bluetooth access is not allowed. Allow Bluetooth in Settings → SwimTracker.'
        : 'Bluetooth permission is not granted. Allow "Nearby devices" in Settings → Apps → SwimTracker.';
    case 'unsupported':
      return 'Bluetooth LE is not available on this device (the iOS Simulator has none). Turn on mock mode to try the app.';
    case 'poweredOn':
      return '';
    default:
      return 'Bluetooth is not ready yet. Try again in a moment.';
  }
}

/**
 * The app's single entry point for Bluetooth: scan, connect, disconnect, and
 * connection-state events. Picks the real ble-plx transport or MockBle.
 * React components read its state with useBle().
 */
class SwimBleManager {
  private real: BleTransport | null = null;
  private mock = new MockBle();
  private listeners = new Set<() => void>();
  private stopStateWatch: (() => void) | null = null;
  private stopDisconnectWatch: (() => void) | null = null;
  private cancelScan: (() => void) | null = null;
  private deviceLink: DeviceLink | null = null;
  private snapshot: BleSnapshot;

  constructor() {
    const nativeAvailable = realBleAvailable();
    this.snapshot = {
      nativeAvailable,
      mockMode: !nativeAvailable,
      btState: nativeAvailable ? 'unknown' : 'poweredOn',
      device: null,
      connection: 'disconnected',
    };
  }

  // ---- store plumbing for useSyncExternalStore ----
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<BleSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ---- transport selection ----
  private transport(): BleTransport {
    if (this.snapshot.mockMode) return this.mock;
    if (!this.real) {
      this.real = createRealBle();
      if (!this.real) {
        this.set({ nativeAvailable: false, mockMode: true, btState: 'poweredOn' });
        return this.mock;
      }
    }
    return this.real;
  }

  private watchState(t: BleTransport) {
    this.stopStateWatch?.();
    this.stopStateWatch = t.onStateChange((btState) => this.set({ btState }));
  }

  async setMockMode(on: boolean): Promise<void> {
    if (!this.snapshot.nativeAvailable) on = true;
    if (on === this.snapshot.mockMode) return;
    this.stopScan();
    await this.disconnect();
    this.stopStateWatch?.();
    this.stopStateWatch = null;
    this.set({ mockMode: on, btState: on ? 'poweredOn' : 'unknown' });
  }

  // ---- scanning ----
  private async settledState(t: BleTransport): Promise<BtState> {
    const now = await t.getState();
    if (now !== 'unknown' && now !== 'resetting') return now;
    return new Promise((resolve) => {
      let stop: (() => void) | null = null;
      const timer = setTimeout(() => {
        stop?.();
        resolve(now);
      }, SETTLE_TIMEOUT_MS);
      stop = t.onStateChange((s) => {
        if (s === 'unknown' || s === 'resetting') return;
        clearTimeout(timer);
        setTimeout(() => stop?.(), 0);
        resolve(s);
      });
    });
  }

  /**
   * Scan for SwimTracker devices for durationMs. Calls onDevice for each new or
   * updated device. Throws BleUserError with a readable message on permission
   * or Bluetooth-state problems.
   */
  async scan(durationMs: number, onDevice: (d: ScannedDevice) => void): Promise<void> {
    this.stopScan();
    const t = this.transport();
    if (!(await t.requestPermissions())) {
      throw new BleUserError(messageForState('unauthorized'));
    }
    const state = await this.settledState(t);
    this.watchState(t);
    this.set({ btState: state });
    if (state !== 'poweredOn') throw new BleUserError(messageForState(state));

    await new Promise<void>((resolve, reject) => {
      let finished = false;
      const finish = (error?: Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        t.stopScan();
        this.cancelScan = null;
        if (error) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => finish(), durationMs);
      this.cancelScan = () => finish();
      t.startScan(onDevice, (e) => finish(new BleUserError(`Scan failed: ${e.message}`)));
    });
  }

  stopScan(): void {
    this.cancelScan?.();
  }

  // ---- connection ----
  async connect(deviceId: string): Promise<ConnectedDevice> {
    this.stopScan();
    const t = this.transport();
    let device: ConnectedDevice;
    bleLog.add('info', `connecting to ${deviceId}${t.kind === 'mock' ? ' (mock)' : ''}`);
    try {
      device = await t.connect(deviceId);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      bleLog.add('error', `connect failed: ${detail}`);
      if (e instanceof BleUserError) throw e;
      throw new BleUserError(
        `Could not connect to SwimTracker. Make sure it is on and nearby.\n(${detail})`,
      );
    }
    this.deviceLink?.close();
    this.deviceLink = new DeviceLink(
      (text) => t.writeRx(device.id, text),
      (listener) => t.onTxData(listener),
      (dir, text) => bleLog.add(dir, text),
    );
    this.stopDisconnectWatch?.();
    this.stopDisconnectWatch = t.onDisconnected(device.id, () => {
      this.stopDisconnectWatch?.();
      this.stopDisconnectWatch = null;
      this.deviceLink?.close();
      this.deviceLink = null;
      if (this.snapshot.connection === 'connected') {
        bleLog.add('error', 'connection lost');
        this.set({ connection: 'lost' });
      }
    });
    bleLog.add('info', 'ready');
    this.set({ device, connection: 'connected' });
    return device;
  }

  /** User-initiated disconnect. Safe to call when not connected. */
  async disconnect(): Promise<void> {
    const { device } = this.snapshot;
    this.stopDisconnectWatch?.();
    this.stopDisconnectWatch = null;
    this.deviceLink?.close();
    this.deviceLink = null;
    this.set({ device: null, connection: 'disconnected' });
    if (device) {
      bleLog.add('info', 'disconnected');
      await this.transport().disconnect(device.id);
    }
  }

  /** Mock mode only: pretend the link dropped, to test the "connection lost" banner. */
  simulateDrop(): void {
    if (this.snapshot.mockMode && this.snapshot.connection === 'connected') this.mock.simulateDrop();
  }

  /** Debug console: send any command text; replies appear in the Bluetooth log. */
  async sendRaw(text: string): Promise<void> {
    await this.link().sendRaw(text);
  }

  /** Command channel to the connected tracker (LIST, GET, ...). Throws if not connected. */
  link(): DeviceLink {
    if (!this.deviceLink || this.snapshot.connection !== 'connected') {
      throw new BleUserError('Not connected to SwimTracker.');
    }
    return this.deviceLink;
  }
}

export const bleManager = new SwimBleManager();
