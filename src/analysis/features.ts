import type { ImuData, Stroke } from '../data/types';
import model from './model.json';

// Must stay identical to features() and is_swimming() in tools/train.py.
// Check with: node tools/evaluate.cjs

export const FS = 100; // Hz
export const WIN = 3 * FS; // training window
export const HOP = FS;
export const TURN_DPS = 125;
export const MAX_TILT_G = 0.5;
const MIN_GYRO_STD = 15;
const FREQS = Array.from({ length: 18 }, (_, i) => (i + 3) / 10); // 0.3 to 2.0 Hz

const COS = FREQS.map((f) => Float64Array.from({ length: WIN }, (_, i) => Math.cos((2 * Math.PI * f * i) / FS)));
const SIN = FREQS.map((f) => Float64Array.from({ length: WIN }, (_, i) => Math.sin((2 * Math.PI * f * i) / FS)));

export type Channels = Float32Array[]; // ax ay az gx gy gz

export function channels(imu: ImuData): Channels {
  return [imu.accel.x, imu.accel.y, imu.accel.z, imu.gyro.x, imu.gyro.y, imu.gyro.z];
}

/** Centred moving average, shrinking at the ends. */
export function movingAverage(x: ArrayLike<number>, width: number): Float64Array {
  const n = x.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
  const half = Math.floor(width / 2);
  return Float64Array.from({ length: n }, (_, i) => {
    const a = Math.max(0, i - half);
    const b = Math.min(n, a + width, i - half + width);
    return (sum[b] - sum[a]) / (b - a);
  });
}

/** Sustained pitch/yaw rate. Strokes rock back and forth and average out; turns don't. */
export function turnRate(ch: Channels): Float64Array {
  const pitch = movingAverage(ch[3], FS / 2);
  const yaw = movingAverage(ch[5], FS / 2);
  return pitch.map((p, i) => Math.hypot(p, yaw[i]));
}

export interface WindowStats {
  swimming: boolean;
  features: number[];
}

export function windowStats(ch: Channels, start: number, turn: Float64Array): WindowStats {
  const mean: number[] = [];
  const std: number[] = [];
  for (const x of ch) {
    let m = 0;
    for (let i = 0; i < WIN; i++) m += x[start + i];
    m /= WIN;
    let v = 0;
    for (let i = 0; i < WIN; i++) v += (x[start + i] - m) ** 2;
    mean.push(m);
    std.push(Math.sqrt(v / WIN));
  }
  let maxTurn = 0;
  // half a filter width in from each edge, so only samples inside the window count
  for (let i = start + FS / 4; i <= start + WIN - FS / 4; i++) if (turn[i] > maxTurn) maxTurn = turn[i];

  const swimming =
    Math.abs(mean[1]) < MAX_TILT_G && Math.hypot(std[3], std[4], std[5]) > MIN_GYRO_STD && maxTurn < TURN_DPS;
  if (!swimming) return { swimming, features: [] };

  let rhythm = FREQS[0];
  let best = -1;
  FREQS.forEach((f, k) => {
    let power = 0;
    for (const c of [3, 4]) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < WIN; i++) {
        const v = ch[c][start + i] - mean[c];
        re += v * COS[k][i];
        im += v * SIN[k][i];
      }
      power += re * re + im * im;
    }
    if (power > best) {
      best = power;
      rhythm = f;
    }
  });
  return {
    swimming,
    features: [...mean.slice(0, 3), ...std.slice(0, 3), ...std.slice(3).map((v) => Math.log(v + 1)), rhythm],
  };
}

/** Probability of each stroke in model.classes order. */
export function classify(features: number[]): number[] {
  const z = features.map((v, i) => (v - model.mean[i]) / model.scale[i]);
  const score = model.coef.map((row, k) => row.reduce((s, w, i) => s + w * z[i], model.intercept[k]));
  const top = Math.max(...score);
  const e = score.map((v) => Math.exp(v - top));
  const total = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / total);
}

export const CLASSES = model.classes as Exclude<Stroke, 'mixed'>[];
