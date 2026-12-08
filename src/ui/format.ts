import type { DistanceUnit } from '../data/types';

/** 754 -> "12:34"; 3725 -> "1:02:05" */
export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** 1200, 'yd' -> "1,200 yd" */
export function formatDistance(distance: number, unit: DistanceUnit): string {
  return `${Math.round(distance).toLocaleString('en-US')} ${unit}`;
}

export function formatNumber(n: number, digits = 0): string {
  return n.toFixed(digits);
}

/** Signal strength as a word, for people who don't read dBm. */
export function rssiLabel(rssi: number | null): string {
  if (rssi == null) return 'Signal unknown';
  const word = rssi >= -60 ? 'Strong' : rssi >= -75 ? 'Good' : rssi >= -88 ? 'Weak' : 'Very weak';
  return `${word} (${rssi} dBm)`;
}
