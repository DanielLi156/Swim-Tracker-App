import { useSyncExternalStore } from 'react';
import { bleManager, type BleSnapshot } from './BleManager';

/** Current Bluetooth/connection state; re-renders when it changes. */
export function useBle(): BleSnapshot {
  return useSyncExternalStore(bleManager.subscribe, bleManager.getSnapshot, bleManager.getSnapshot);
}
