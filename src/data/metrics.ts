import type { Lap, Session, SessionDetail, SessionSummary, Stroke } from './types';

/** Strokes per minute for one lap. */
export function lapStrokeRate(lap: Lap): number {
  return lap.timeSec > 0 ? (lap.strokeCount / lap.timeSec) * 60 : 0;
}

/** Distance covered per stroke (in the session's unit). */
export function lapDistancePerStroke(lap: Lap, poolLength: number): number {
  return lap.strokeCount > 0 ? poolLength / lap.strokeCount : 0;
}

/** The stroke used for most of the distance, or 'mixed' if none covers at least 60%. */
export function mainStrokeOf(laps: Lap[]): Stroke {
  if (laps.length === 0) return 'mixed';
  const counts = new Map<Stroke, number>();
  for (const lap of laps) counts.set(lap.stroke, (counts.get(lap.stroke) ?? 0) + 1);
  let best: Stroke = 'mixed';
  let bestCount = 0;
  counts.forEach((n, stroke) => {
    if (n > bestCount) {
      best = stroke;
      bestCount = n;
    }
  });
  return bestCount / laps.length >= 0.6 ? best : 'mixed';
}

/** Session list row built from its laps. */
export function sessionFromLaps(
  id: number,
  laps: Lap[],
  poolLength: number,
  unit: Session['distanceUnit'],
): Session {
  return {
    id,
    durationSec: laps.reduce((t, l) => t + l.timeSec, 0),
    distance: laps.length * poolLength,
    distanceUnit: unit,
    mainStroke: mainStrokeOf(laps),
  };
}

export function summarize(detail: SessionDetail): SessionSummary {
  const { laps, poolLength, session } = detail;
  const swimTime = laps.reduce((t, l) => t + l.timeSec, 0);
  const totalStrokes = laps.reduce((t, l) => t + l.strokeCount, 0);
  const totalDistance = laps.length * poolLength;
  return {
    totalDistance,
    distanceUnit: session.distanceUnit,
    totalTimeSec: session.durationSec,
    lapCount: laps.length,
    pacePer100Sec: totalDistance > 0 ? (swimTime / totalDistance) * 100 : 0,
    totalStrokes,
    avgStrokeRate: swimTime > 0 ? (totalStrokes / swimTime) * 60 : 0,
  };
}
