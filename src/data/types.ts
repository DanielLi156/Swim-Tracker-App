export type Stroke = 'freestyle' | 'backstroke' | 'breaststroke' | 'butterfly' | 'mixed';

export type DistanceUnit = 'yd' | 'm';

/** One row in the sessions list. */
export interface Session {
  id: number; // session index on the device (1-based)
  sampleCount: number;
  durationSec: number;
  /** Known once the recording has been downloaded and analyzed. */
  result?: SessionResult;
}

export interface SessionResult {
  distance: number;
  distanceUnit: DistanceUnit;
  mainStroke: Stroke | null; // null = no swimming found
}

/** One length of the pool. Stroke rate and distance per stroke are derived (see metrics.ts). */
export interface Lap {
  index: number; // 1-based
  stroke: Stroke;
  timeSec: number;
  strokeCount: number;
}

export interface SessionDetail {
  session: Session;
  poolLength: number;
  distanceUnit: DistanceUnit;
  laps: Lap[];
  imu: ImuData;
}

/** Raw IMU recording downloaded from the device, in physical units. */
export interface ImuData {
  sampleRateHz: number;
  sampleCount: number;
  accel: { x: Float32Array; y: Float32Array; z: Float32Array }; // g
  gyro: { x: Float32Array; y: Float32Array; z: Float32Array }; // deg/s
}

/** Totals shown on the detail screen's summary card. Computed from SessionDetail. */
export interface SessionSummary {
  totalDistance: number;
  distanceUnit: DistanceUnit;
  totalTimeSec: number;
  lapCount: number;
  pacePer100Sec: number;
  totalStrokes: number;
  avgStrokeRate: number; // strokes per minute
}
