import type { BleTransport } from './types';

// No Bluetooth in the browser.
export function realBleAvailable(): boolean {
  return false;
}

export function createRealBle(): BleTransport | null {
  return null;
}
