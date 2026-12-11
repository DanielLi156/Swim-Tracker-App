import type { ImuData, Lap, Stroke } from '../data/types';
import { CLASSES, FS, HOP, MAX_TILT_G, TURN_DPS, WIN, channels, classify, movingAverage, turnRate, windowStats, type Channels } from './features';

/**
 * Swim analysis of one recording:
 *   1. find stretches of swimming (body horizontal and moving)
 *   2. split them into laps at wall turns
 *   3. classify each lap's stroke from its 3 s windows (trained model)
 *   4. count strokes from the body-roll or pitch rhythm
 */

const MAX_GAP_S = 10; // a longer break between swimming windows is a rest, not a turn
const STAND_S = 2;
const MIN_SWIM_S = 5;
const MIN_LAP_S = 8;

interface Win {
  center: number; // sample index
  probs: number[];
}

export function analyzeLaps(imu: ImuData): Lap[] {
  const ch = channels(imu);
  const n = imu.sampleCount;
  const turn = turnRate(ch);

  const wins: Win[] = [];
  for (let s = 0; s + WIN <= n; s += HOP) {
    const w = windowStats(ch, s, turn);
    if (w.swimming) wins.push({ center: s + WIN / 2, probs: classify(w.features) });
  }

  const tilt = movingAverage(ch[1], FS);
  const swims: Win[][] = [];
  for (const w of wins) {
    const last = swims[swims.length - 1];
    const prev = last?.[last.length - 1].center;
    if (prev !== undefined && w.center - prev <= MAX_GAP_S * FS && !stood(tilt, prev, w.center)) last.push(w);
    else swims.push([w]);
  }

  const laps: Lap[] = [];
  for (const swim of swims) {
    const first = swim[0].center;
    const last = swim[swim.length - 1].center;
    if (last - first + HOP < MIN_SWIM_S * FS) continue;

    // Extend to where the swimmer became horizontal / stood up.
    const from = extend(tilt, first, -1, 5 * FS);
    const to = extend(tilt, last, 1, 5 * FS);
    const turns = findTurns(turn, first, last);
    const bounds = [from, ...turns, to];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const [a, b] = [bounds[i], bounds[i + 1]];
      const inLap = swim.filter((w) => w.center >= a && w.center < b);
      if (inLap.length === 0) continue;
      const votes = CLASSES.map((_, k) => inLap.reduce((t, w) => t + w.probs[k], 0));
      const stroke = CLASSES[votes.indexOf(Math.max(...votes))];
      laps.push({
        index: laps.length + 1,
        stroke,
        timeSec: (b - a) / FS,
        strokeCount: countStrokes(ch, turn, stroke, a, b),
      });
    }
  }
  return laps;
}

/** Upright for a while between two points: a rest at the wall. Open turns are shorter. */
function stood(tilt: Float64Array, from: number, to: number): boolean {
  let run = 0;
  for (let i = from; i < to; i++) {
    run = tilt[i] > MAX_TILT_G ? run + 1 : 0;
    if (run >= STAND_S * FS) return true;
  }
  return false;
}

function extend(tilt: Float64Array, from: number, dir: 1 | -1, max: number): number {
  let i = from;
  while (Math.abs(i - from) < max && i + dir >= 0 && i + dir < tilt.length && Math.abs(tilt[i + dir]) < MAX_TILT_G) i += dir;
  return i;
}

function findTurns(turn: Float64Array, from: number, to: number): number[] {
  const peaks: number[] = [];
  for (let i = from; i < to; i++) {
    if (turn[i] < TURN_DPS) continue;
    const last = peaks[peaks.length - 1];
    if (last !== undefined && i - last < MIN_LAP_S * FS) {
      if (turn[i] > turn[last]) peaks[peaks.length - 1] = i;
    } else peaks.push(i);
  }
  return peaks;
}

// Tuned on the hand-counted swims in data/labels.csv (node tools/evaluate.cjs).
export const COUNT = { rollFrac: 0.65, pitchFrac: 0.6, turnGuardS: 0.5 };

/**
 * Freestyle/backstroke: every arm pull rolls the body one way, so count
 * alternating roll swings. Breaststroke/butterfly: count forward pitch dips.
 * A swing counts if its peak passes a fraction of this lap's typical swing and
 * it isn't part of a wall turn.
 */
export function countStrokes(ch: Channels, turn: Float64Array, stroke: Stroke, from: number, to: number): number {
  const roll = stroke === 'freestyle' || stroke === 'backstroke';
  const raw = ch[roll ? 4 : 3].subarray(from, to);
  const sig = movingAverage(movingAverage(raw, 20), 20);
  const size = Array.from(sig, (v) => (roll ? Math.abs(v) : Math.max(0, -v))).sort((x, y) => x - y);
  const typical = size[Math.floor(size.length * 0.95)] ?? 0;
  const limit = typical * (roll ? COUNT.rollFrac : COUNT.pitchFrac);

  const guard = COUNT.turnGuardS * FS;
  const nearTurn = (i: number) => {
    const end = Math.min(turn.length - 1, from + i + guard);
    for (let k = Math.max(0, from + i - guard); k <= end; k++) if (turn[k] >= TURN_DPS) return true;
    return false;
  };

  let count = 0;
  let side = 0; // direction of the swing in progress
  let peak = -1;
  const finish = () => {
    if (peak >= 0 && !nearTurn(peak)) count++;
    peak = -1;
  };
  for (let i = 0; i < sig.length; i++) {
    const v = sig[i];
    const now = v < -limit ? -1 : v > (roll ? limit : 0) ? 1 : 0;
    if (now !== 0 && now !== side) {
      finish();
      side = now;
    }
    const counts = now === -1 || (roll && now === 1);
    if (counts && (peak < 0 || Math.abs(v) > Math.abs(sig[peak]))) peak = i;
  }
  finish();
  return count;
}
