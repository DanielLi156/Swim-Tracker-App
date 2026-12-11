import type { DownloadOptions } from '../device/DeviceLink';
import { DeviceSessionSource } from './DeviceSessionSource';
import type { Session, SessionDetail } from './types';

/** Where the screens get session data from. Screens only talk to this interface. */
export interface SessionSource {
  /** Sessions stored on the connected device, newest first. */
  listSessions(): Promise<Session[]>;
  /** Download one recording and analyze it. Can take a while; reports progress. */
  getSessionDetail(id: number, opts?: DownloadOptions): Promise<SessionDetail>;
  /** Delete every session on the device. Cannot be undone. */
  eraseAll(): Promise<void>;
}

let current: SessionSource = new DeviceSessionSource();

export function getSessionSource(): SessionSource {
  return current;
}

/** Swap the implementation (e.g. for tests). */
export function setSessionSource(source: SessionSource): void {
  current = source;
}
