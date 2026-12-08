import type { DownloadOptions } from '../device/DeviceLink';
import { DeviceSessionSource } from './DeviceSessionSource';
import type { ImuData, Session, SessionDetail } from './types';

/**
 * Where the screens get session data from. Screens only talk to this interface.
 */
export interface SessionSource {
  /** Sessions stored on the connected device, newest first. */
  listSessions(): Promise<Session[]>;
  /** Summary and laps for one session (laps are placeholders for now). */
  getSessionDetail(id: number): Promise<SessionDetail>;
  /** Download the session's raw IMU recording. Can take a while; reports progress. */
  getImuData(id: number, opts?: DownloadOptions): Promise<ImuData>;
}

let current: SessionSource = new DeviceSessionSource();

export function getSessionSource(): SessionSource {
  return current;
}

/** Swap the implementation (e.g. for tests). */
export function setSessionSource(source: SessionSource): void {
  current = source;
}
