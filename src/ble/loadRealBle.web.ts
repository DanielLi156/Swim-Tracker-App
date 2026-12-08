import type { BleTransport } from './types';

// No Web Bluetooth support: the web build always runs in mock mode.
export function realBleAvailable(): boolean {
  return false;
}

export function createRealBle(): BleTransport | null {
  return null;
}
