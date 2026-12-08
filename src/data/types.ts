export type Stroke = 'freestyle' | 'backstroke' | 'breaststroke' | 'butterfly' | 'mixed';

export type DistanceUnit = 'yd' | 'm';

/** One row in the sessions list. */
export interface Session {
  id: number;
  durationSec: number;
  distance: number;
  distanceUnit: DistanceUnit;
  mainStroke: Stroke;
}

/** One length of the pool. Stroke rate and distance per stroke are derived (see metrics.ts). */
export interface Lap {
  index: number; // 1-based
  stroke: Stroke;
  timeSec: number;
  strokeCount: number;
}

/** A sampled signal for the "Motion data" chart (e.g. accelerometer Z). */
export interface MotionSeries {
  label: string;
  unit: string;
  sampleRateHz: number;
  samples: number[];
}

export interface SessionDetail {
  session: Session;
  poolLength: number; // in session.distanceUnit
  laps: Lap[];
  motion: MotionSeries[];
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
