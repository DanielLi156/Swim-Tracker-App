// Only loaded through loadRealBle(), after checking the native module exists.
import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager as PlxManager, State, type Device, type Subscription } from 'react-native-ble-plx';
import { asciiToBytes, base64ToBytes, bytesToBase64 } from '../device/bytes';
import { bleLog } from './bleLog';
import {
  ANDROID_MTU,
  BleUserError,
  DEVICE_NAME,
  NUS_RX_UUID,
  NUS_SERVICE_UUID,
  NUS_TX_UUID,
  type BleTransport,
  type BtState,
  type ConnectedDevice,
  type ScannedDevice,
} from './types';

const STATE_MAP: Record<State, BtState> = {
  [State.Unknown]: 'unknown',
  [State.Resetting]: 'resetting',
  [State.Unsupported]: 'unsupported',
  [State.Unauthorized]: 'unauthorized',
  [State.PoweredOff]: 'poweredOff',
  [State.PoweredOn]: 'poweredOn',
};

const sameUuid = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function isSwimTracker(d: Device): boolean {
  if (d.serviceUUIDs?.some((u) => sameUuid(u, NUS_SERVICE_UUID))) return true;
  return d.name === DEVICE_NAME || d.localName === DEVICE_NAME;
}

export class RealBle implements BleTransport {
  readonly kind = 'real' as const;
  private manager = new PlxManager();
  private txSub: Subscription | null = null;
  private txListeners = new Set<(bytes: Uint8Array) => void>();

  async getState(): Promise<BtState> {
    return STATE_MAP[await this.manager.state()];
  }

  onStateChange(listener: (state: BtState) => void): () => void {
    const sub = this.manager.onStateChange((s) => listener(STATE_MAP[s]), true);
    return () => sub.remove();
  }

  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true; // iOS prompts by itself on first use
    const P = PermissionsAndroid.PERMISSIONS;
    const wanted =
      Number(Platform.Version) >= 31
        ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT]
        : [P.ACCESS_FINE_LOCATION];
    const result = await PermissionsAndroid.requestMultiple(wanted);
    return wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
  }

  startScan(onDevice: (d: ScannedDevice) => void, onError: (e: Error) => void): void {
    // iOS: filter by the NUS service (names can be cached or missing on iOS).
    // Android: scan everything and match name or advertised service, in case the
    // UUID is only in the scan response.
    const filter = Platform.OS === 'ios' ? [NUS_SERVICE_UUID] : null;
    this.manager
      .startDeviceScan(filter, { allowDuplicates: false }, (error, device) => {
        if (error) {
          onError(error);
          return;
        }
        if (!device || (Platform.OS !== 'ios' && !isSwimTracker(device))) return;
        onDevice({
          id: device.id,
          name: device.name ?? device.localName ?? DEVICE_NAME,
          rssi: device.rssi,
        });
      })
      .catch(onError);
  }

  stopScan(): void {
    this.manager.stopDeviceScan().catch(() => {});
  }

  async connect(deviceId: string): Promise<ConnectedDevice> {
    const device = await this.manager.connectToDevice(deviceId, {
      timeout: 10000,
      // iOS negotiates MTU automatically; only ask on Android.
      ...(Platform.OS === 'android' ? { requestMTU: ANDROID_MTU } : {}),
    });
    bleLog.add('info', `connected to ${device.name ?? device.localName ?? '?'} (${device.id}), MTU ${device.mtu}`);
    try {
      await device.discoverAllServicesAndCharacteristics();
      const services = await device.services();
      const nus = services.find((s) => sameUuid(s.uuid, NUS_SERVICE_UUID));
      if (!nus) {
        throw new BleUserError('This device does not have the SwimTracker data service (Nordic UART).');
      }
      const chars = await nus.characteristics();
      for (const c of chars) {
        const props = [
          c.isNotifiable && 'notify',
          c.isIndicatable && 'indicate',
          c.isWritableWithResponse && 'write',
          c.isWritableWithoutResponse && 'writeNR',
          c.isReadable && 'read',
        ].filter(Boolean);
        bleLog.add('info', `char ${c.uuid.slice(0, 8)}: ${props.join(', ') || 'no properties'}`);
      }
      if (!chars.some((c) => sameUuid(c.uuid, NUS_TX_UUID)) || !chars.some((c) => sameUuid(c.uuid, NUS_RX_UUID))) {
        throw new BleUserError('SwimTracker data service is missing its RX/TX characteristics.');
      }
      this.txSub?.remove();
      this.txSub = this.manager.monitorCharacteristicForDevice(
        deviceId,
        NUS_SERVICE_UUID,
        NUS_TX_UUID,
        (error, characteristic) => {
          if (error) {
            // Normal when the link closes; otherwise the TX subscription failed.
            bleLog.add('error', `TX notifications stopped: ${error.message}`);
            return;
          }
          if (!characteristic?.value) {
            bleLog.add('info', 'empty TX notification');
            return;
          }
          const bytes = base64ToBytes(characteristic.value);
          if (bytes.length > 0) this.txListeners.forEach((l) => l(bytes));
          else bleLog.add('info', 'empty TX notification');
        },
      );
      bleLog.add('info', 'subscribed to TX notifications');
      return { id: device.id, name: device.name ?? device.localName ?? DEVICE_NAME };
    } catch (e) {
      await this.manager.cancelDeviceConnection(deviceId).catch(() => {});
      throw e;
    }
  }

  async disconnect(deviceId: string): Promise<void> {
    this.txSub?.remove();
    this.txSub = null;
    await this.manager.cancelDeviceConnection(deviceId).catch(() => {});
  }

  onDisconnected(deviceId: string, listener: () => void): () => void {
    const sub = this.manager.onDeviceDisconnected(deviceId, () => {
      this.txSub?.remove();
      this.txSub = null;
      listener();
    });
    return () => sub.remove();
  }

  async writeRx(deviceId: string, text: string): Promise<void> {
    await this.manager.writeCharacteristicWithResponseForDevice(
      deviceId,
      NUS_SERVICE_UUID,
      NUS_RX_UUID,
      bytesToBase64(asciiToBytes(text)),
    );
  }

  onTxData(listener: (bytes: Uint8Array) => void): () => void {
    this.txListeners.add(listener);
    return () => this.txListeners.delete(listener);
  }
}
