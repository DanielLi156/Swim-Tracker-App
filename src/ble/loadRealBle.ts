import Constants, { ExecutionEnvironment } from 'expo-constants';
import { NativeModules } from 'react-native';
import type { BleTransport } from './types';

/**
 * True if this build contains the react-native-ble-plx native module.
 * False in Expo Go. (A dev build in the iOS Simulator has the module but
 * reports 'unsupported'; the user then switches on mock mode.)
 */
export function realBleAvailable(): boolean {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  return NativeModules.BlePlx != null;
}

/**
 * Creates the real transport. react-native-ble-plx is only required (via RealBle)
 * from here, never at the top level, so Expo Go and web never load it.
 * Creating it on iOS triggers the Bluetooth permission prompt on first use.
 */
export function createRealBle(): BleTransport | null {
  if (!realBleAvailable()) return null;
  try {
    const { RealBle } = require('./RealBle') as typeof import('./RealBle');
    return new RealBle();
  } catch (e) {
    console.warn('BLE native module failed to load, using mock', e);
    return null;
  }
}
