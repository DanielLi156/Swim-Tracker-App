import { mainStrokeOf } from './metrics';
import type { DistanceUnit, Lap, Session, Stroke } from './types';

/**
 * MADE-UP swim analysis. Laps, strokes and distance are invented from the real
 * session length so the UI has something to show. Replace this module with real
 * analysis of the IMU data later; nothing else needs to change.
 */

export const PLACEHOLDER_POOL: { length: number; unit: DistanceUnit } = { length: 25, unit: 'yd' };

const AVG_LAP_SEC = 22;

const STROKE_STYLE: Record<Exclude<Stroke, 'mixed'>, { sec: number; strokes: number }> = {
  freestyle: { sec: 19, strokes: 16 },
  backstroke: { sec: 22, strokes: 18 },
  breaststroke: { sec: 25, strokes: 11 },
  butterfly: { sec: 21, strokes: 12 },
};

// A few workout shapes; picked per session so sessions look different.
const PLANS: Exclude<Stroke, 'mixed'>[][] = [
  ['freestyle'],
  ['freestyle', 'backstroke', 'breaststroke', 'freestyle'],
  ['breaststroke', 'breaststroke', 'freestyle'],
  ['backstroke', 'backstroke', 'backstroke', 'freestyle'],
  ['butterfly', 'backstroke', 'breaststroke', 'freestyle'],
];

function seededRandom(seed: number): () => number {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/** Invented laps whose times add up to the real duration. Deterministic per session. */
export function placeholderLaps(sessionId: number, durationSec: number): Lap[] {
  const count = Math.max(1, Math.round(durationSec / AVG_LAP_SEC));
  const rand = seededRandom(sessionId * 7 + count);
  const plan = PLANS[(sessionId - 1) % PLANS.length];

  const raw = Array.from({ length: count }, (_, i) => {
    const stroke = plan[Math.floor((i / count) * plan.length)];
    const style = STROKE_STYLE[stroke];
    return { stroke, weight: style.sec * (0.9 + rand() * 0.2), style };
  });
  const totalWeight = raw.reduce((t, r) => t + r.weight, 0);

  let used = 0;
  return raw.map((r, i) => {
    const timeSec =
      i === count - 1
        ? Math.max(1, Math.round(durationSec) - used)
        : Math.max(1, Math.round((r.weight / totalWeight) * durationSec));
    used += timeSec;
    const strokeCount = Math.max(1, Math.round(r.style.strokes * (timeSec / r.style.sec) * (0.9 + rand() * 0.2)));
    return { index: i + 1, stroke: r.stroke, timeSec, strokeCount };
  });
}

/** Session row: real id/duration, placeholder distance and stroke. */
export function buildSession(id: number, sampleCount: number, sampleRateHz: number): Session {
  const durationSec = sampleCount / sampleRateHz;
  const laps = placeholderLaps(id, durationSec);
  return {
    id,
    sampleCount,
    durationSec,
    distance: laps.length * PLACEHOLDER_POOL.length,
    distanceUnit: PLACEHOLDER_POOL.unit,
    mainStroke: mainStrokeOf(laps),
  };
}
