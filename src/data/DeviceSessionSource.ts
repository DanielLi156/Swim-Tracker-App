import { bleManager } from '../ble/BleManager';
import type { DownloadOptions } from '../device/DeviceLink';
import { decodeImu, SAMPLE_BYTES, SAMPLE_RATE_HZ } from '../device/imu';
import { buildSession, placeholderLaps, PLACEHOLDER_POOL } from './placeholderAnalysis';
import type { SessionSource } from './SessionSource';
import type { ImuData, Session, SessionDetail } from './types';

/**
 * Sessions from the connected SwimTracker (real device or the mock firmware).
 * Session list and IMU data are real; laps/strokes/distance come from
 * placeholderAnalysis until real analysis is written.
 * Downloads are kept in memory for this app run only (no local storage yet).
 */
export class DeviceSessionSource implements SessionSource {
  private sessions = new Map<number, Session>();
  private imuCache = new Map<string, ImuData>();

  async listSessions(): Promise<Session[]> {
    const entries = await bleManager.link().list();
    this.sessions.clear();
    const list = entries.map((e) => buildSession(e.index, e.sampleCount, SAMPLE_RATE_HZ));
    list.forEach((s) => this.sessions.set(s.id, s));
    return list.reverse();
  }

  private async session(id: number): Promise<Session> {
    if (!this.sessions.has(id)) await this.listSessions();
    const s = this.sessions.get(id);
    if (!s) throw new Error(`Session ${id} is not on the device.`);
    return s;
  }

  async getSessionDetail(id: number): Promise<SessionDetail> {
    const session = await this.session(id);
    return {
      session,
      poolLength: PLACEHOLDER_POOL.length,
      laps: placeholderLaps(id, session.durationSec),
    };
  }

  async getImuData(id: number, opts?: DownloadOptions): Promise<ImuData> {
    const session = await this.session(id);
    const deviceId = bleManager.getSnapshot().device?.id ?? '';
    const key = `${deviceId}:${id}:${session.sampleCount}`;
    const cached = this.imuCache.get(key);
    if (cached) return cached;
    const bytes = await bleManager.link().download(id, session.sampleCount * SAMPLE_BYTES, opts);
    const imu = decodeImu(bytes);
    this.imuCache.set(key, imu);
    return imu;
  }
}
