import type { BleTransport, BtState, ConnectedDevice, ScannedDevice } from '../ble/types';
import { DEVICE_NAME } from '../ble/types';

const MOCK_DEVICE: ScannedDevice = { id: 'MOCK-0001', name: DEVICE_NAME, rssi: -58 };

/** Fake radio: always powered on, finds one SwimTracker, connects instantly. */
export class MockBle implements BleTransport {
  readonly kind = 'mock' as const;
  private scanTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectListeners = new Map<string, Set<() => void>>();

  async getState(): Promise<BtState> {
    return 'poweredOn';
  }

  onStateChange(listener: (state: BtState) => void): () => void {
    listener('poweredOn');
    return () => {};
  }

  async requestPermissions(): Promise<boolean> {
    return true;
  }

  startScan(onDevice: (d: ScannedDevice) => void): void {
    this.stopScan();
    this.scanTimer = setTimeout(() => onDevice({ ...MOCK_DEVICE }), 600);
  }

  stopScan(): void {
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = null;
  }

  async connect(deviceId: string): Promise<ConnectedDevice> {
    if (deviceId !== MOCK_DEVICE.id) throw new Error('Unknown mock device');
    return { id: MOCK_DEVICE.id, name: MOCK_DEVICE.name };
  }

  async disconnect(deviceId: string): Promise<void> {
    this.disconnectListeners.get(deviceId)?.forEach((l) => l());
  }

  onDisconnected(deviceId: string, listener: () => void): () => void {
    const set = this.disconnectListeners.get(deviceId) ?? new Set();
    set.add(listener);
    this.disconnectListeners.set(deviceId, set);
    return () => set.delete(listener);
  }

  onTxData(): () => void {
    return () => {};
  }

  /** Test helper: pretend the device dropped the link (e.g. walked out of range). */
  simulateDrop(): void {
    this.disconnect(MOCK_DEVICE.id);
  }
}
