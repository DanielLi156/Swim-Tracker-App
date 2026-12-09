import { useSyncExternalStore } from 'react';

export type LogDir = 'out' | 'in' | 'info' | 'error';

export interface LogEntry {
  id: number;
  time: number;
  dir: LogDir;
  text: string;
}

const MAX_ENTRIES = 400;

/**
 * In-app Bluetooth log: commands sent, raw bytes received, connection events.
 * Shown by BleLogPanel so problems can be debugged on the phone.
 */
class BleLog {
  private entries: LogEntry[] = [];
  private listeners = new Set<() => void>();
  private nextId = 1;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;

  add(dir: LogDir, text: string) {
    this.entries = [...this.entries.slice(-(MAX_ENTRIES - 1)), { id: this.nextId++, time: Date.now(), dir, text }];
    if (__DEV__) console.log(`[SwimTracker] ${symbol(dir)} ${text}`);
    // batch UI updates: downloads produce many entries per second
    if (!this.notifyTimer) {
      this.notifyTimer = setTimeout(() => {
        this.notifyTimer = null;
        this.listeners.forEach((l) => l());
      }, 150);
    }
  }

  clear() {
    this.entries = [];
    this.listeners.forEach((l) => l());
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = () => this.entries;
}

export function symbol(dir: LogDir): string {
  return dir === 'out' ? '→' : dir === 'in' ? '←' : dir === 'error' ? '✕' : '·';
}

export const bleLog = new BleLog();

export function useBleLog(): LogEntry[] {
  return useSyncExternalStore(bleLog.subscribe, bleLog.getSnapshot, bleLog.getSnapshot);
}
