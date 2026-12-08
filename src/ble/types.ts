/** Nordic UART Service used by the SwimTracker firmware. */
export const NUS_SERVICE_UUID = '6E400001-B5A3-F393-E0A9-E50E24DCCA9E';
export const NUS_RX_UUID = '6E400002-B5A3-F393-E0A9-E50E24DCCA9E'; // phone writes
export const NUS_TX_UUID = '6E400003-B5A3-F393-E0A9-E50E24DCCA9E'; // phone subscribes
export const DEVICE_NAME = 'SwimTracker';
export const ANDROID_MTU = 247;

export type BtState =
  | 'unknown'
  | 'resetting'
  | 'unsupported'
  | 'unauthorized'
  | 'poweredOff'
  | 'poweredOn';

export interface ScannedDevice {
  /** ble-plx device id: a UUID on iOS, the MAC address on Android. */
  id: string;
  name: string;
  rssi: number | null;
}

export interface ConnectedDevice {
  id: string;
  name: string;
}

/** An error whose message is safe to show to the user as-is. */
export class BleUserError extends Error {}

/**
 * The low-level radio. Implemented by RealBle (react-native-ble-plx) and MockBle.
 * Screens never use this directly; they go through BleManager.
 */
export interface BleTransport {
  readonly kind: 'real' | 'mock';
  getState(): Promise<BtState>;
  onStateChange(listener: (state: BtState) => void): () => void;
  /** Android runtime permissions. Resolves false if the user denied them. */
  requestPermissions(): Promise<boolean>;
  startScan(onDevice: (d: ScannedDevice) => void, onError: (e: Error) => void): void;
  stopScan(): void;
  /** Connect, discover services, check for NUS, subscribe to TX. */
  connect(deviceId: string): Promise<ConnectedDevice>;
  disconnect(deviceId: string): Promise<void>;
  /** Fires when the link drops for any reason (including our own disconnect). */
  onDisconnected(deviceId: string, listener: () => void): () => void;
  /** Write text to the NUS RX characteristic (forwarded to the STM32 UART). */
  writeRx(deviceId: string, text: string): Promise<void>;
  /** Bytes from TX notifications (STM32 UART output). */
  onTxData(listener: (bytes: Uint8Array) => void): () => void;
}
