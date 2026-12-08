import { DummySessionSource } from './DummySessionSource';
import type { Session, SessionDetail } from './types';

/**
 * Where the screens get session data from. Screens only talk to this interface.
 * Today it is backed by hard-coded dummy data; later a device-backed implementation
 * (download over BLE + analysis) will implement the same two methods.
 */
export interface SessionSource {
  listSessions(): Promise<Session[]>;
  getSessionDetail(id: number): Promise<SessionDetail>;
}

let current: SessionSource = new DummySessionSource();

export function getSessionSource(): SessionSource {
  return current;
}

/** Swap the implementation (e.g. to a device-backed source once downloads exist). */
export function setSessionSource(source: SessionSource): void {
  current = source;
}
