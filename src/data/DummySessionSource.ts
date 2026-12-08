import { sessionFromLaps } from './metrics';
import type { SessionSource } from './SessionSource';
import type { DistanceUnit, Lap, MotionSeries, Session, SessionDetail, Stroke } from './types';

/**
 * Hard-coded dummy sessions for the UI phase. Lap times and stroke counts are
 * generated from a fixed seed so the numbers are stable between reloads.
 */

interface DummySpec {
  id: number;
  unit: DistanceUnit;
  poolLength: number;
  sets: [Stroke, number][]; // [stroke, number of laps]
}

const SPECS: DummySpec[] = [
  { id: 1, unit: 'yd', poolLength: 25, sets: [['freestyle', 40]] },
  { id: 2, unit: 'yd', poolLength: 25, sets: [['freestyle', 8], ['backstroke', 8], ['breaststroke', 8], ['butterfly', 4], ['freestyle', 8]] },
  { id: 3, unit: 'yd', poolLength: 25, sets: [['freestyle', 48]] },
  { id: 4, unit: 'm', poolLength: 50, sets: [['breaststroke', 12], ['freestyle', 4]] },
  { id: 5, unit: 'yd', poolLength: 25, sets: [['backstroke', 16], ['freestyle', 4]] },
];

// Typical 25-yard lap time and stroke count per stroke.
const BASE: Record<Exclude<Stroke, 'mixed'>, { sec: number; strokes: number }> = {
  freestyle: { sec: 19, strokes: 16 },
  backstroke: { sec: 22, strokes: 18 },
  breaststroke: { sec: 25, strokes: 11 },
  butterfly: { sec: 21, strokes: 12 },
};

function seededRandom(seed: number): () => number {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function buildLaps(spec: DummySpec): Lap[] {
  const rand = seededRandom(spec.id);
  const scale = spec.poolLength / (spec.unit === 'm' ? 22.86 : 25); // relative to 25 yd
  const laps: Lap[] = [];
  for (const [stroke, count] of spec.sets) {
    const base = BASE[stroke === 'mixed' ? 'freestyle' : stroke];
    for (let i = 0; i < count; i++) {
      laps.push({
        index: laps.length + 1,
        stroke,
        timeSec: Math.round(base.sec * scale + (rand() - 0.3) * 4),
        strokeCount: Math.round(base.strokes * scale + (rand() - 0.5) * 3),
      });
    }
  }
  return laps;
}

function buildMotion(spec: DummySpec): MotionSeries[] {
  const rate = 25; // Hz
  const n = rate * 8; // 8 seconds
  const accel: number[] = [];
  const gyro: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    accel.push(1 + 0.6 * Math.sin(2 * Math.PI * 0.75 * t) + 0.15 * Math.sin(2 * Math.PI * 3 * t + spec.id));
    gyro.push(120 * Math.sin(2 * Math.PI * 0.75 * t + Math.PI / 3));
  }
  return [
    { label: 'Accel Z', unit: 'g', sampleRateHz: rate, samples: accel },
    { label: 'Gyro X', unit: 'deg/s', sampleRateHz: rate, samples: gyro },
  ];
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DummySessionSource implements SessionSource {
  async listSessions(): Promise<Session[]> {
    await wait(400); // feel like a device query
    return SPECS.map((s) => sessionFromLaps(s.id, buildLaps(s), s.poolLength, s.unit)).reverse();
  }

  async getSessionDetail(id: number): Promise<SessionDetail> {
    await wait(200);
    const spec = SPECS.find((s) => s.id === id);
    if (!spec) throw new Error(`Session ${id} not found`);
    const laps = buildLaps(spec);
    return {
      session: sessionFromLaps(spec.id, laps, spec.poolLength, spec.unit),
      poolLength: spec.poolLength,
      laps,
      motion: buildMotion(spec),
    };
  }
}
