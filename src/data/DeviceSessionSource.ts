import { analyzeLaps } from '../analysis/analyze';
import { bleManager } from '../ble/BleManager';
import type { DownloadOptions } from '../device/DeviceLink';
import { decodeImu, SAMPLE_BYTES, SAMPLE_RATE_HZ } from '../device/imu';
import { mainStrokeOf } from './metrics';
import type { SessionSource } from './SessionSource';
import type { DistanceUnit, Session, SessionDetail } from './types';

/** Distance is laps x pool length, so change this if you swim in a different pool. */
const POOL: { length: number; unit: DistanceUnit } = { length: 25, unit: 'yd' };

/**
 * Sessions from the connected SwimTracker. Analyzed sessions are kept in
 * memory until the app closes.
 */
export class DeviceSessionSource implements SessionSource {
  private sessions = new Map<number, Session>();
  private details = new Map<string, SessionDetail>();

  private key(id: number, sampleCount: number): string {
    return `${bleManager.getSnapshot().device?.id ?? ''}:${id}:${sampleCount}`;
  }

  async listSessions(): Promise<Session[]> {
    const entries = await bleManager.link().list();
    const list = entries.map(
      ({ index, sampleCount }): Session =>
        this.details.get(this.key(index, sampleCount))?.session ?? {
          id: index,
          sampleCount,
          durationSec: sampleCount / SAMPLE_RATE_HZ,
        },
    );
    this.sessions = new Map(list.map((s) => [s.id, s]));
    return list.reverse();
  }

  async eraseAll(): Promise<void> {
    await bleManager.link().erase();
    // Session numbers restart at 1, so forget everything cached for this tracker.
    this.sessions.clear();
    this.details.clear();
  }

  async getSessionDetail(id: number, opts?: DownloadOptions): Promise<SessionDetail> {
    if (!this.sessions.has(id)) await this.listSessions();
    const session = this.sessions.get(id);
    if (!session) throw new Error(`Session ${id} is not on the device.`);

    const key = this.key(id, session.sampleCount);
    const cached = this.details.get(key);
    if (cached) return cached;

    const bytes = await bleManager.link().download(id, session.sampleCount * SAMPLE_BYTES, opts);
    const imu = decodeImu(bytes);
    const laps = analyzeLaps(imu);
    const detail: SessionDetail = {
      session: {
        ...session,
        result: {
          distance: laps.length * POOL.length,
          distanceUnit: POOL.unit,
          mainStroke: laps.length > 0 ? mainStrokeOf(laps) : null,
        },
      },
      poolLength: POOL.length,
      distanceUnit: POOL.unit,
      laps,
      imu,
    };
    this.details.set(key, detail);
    return detail;
  }
}
