import type { ImuData } from '../data/types';

// Must match the STM32 firmware (main.c).
export const SAMPLE_RATE_HZ = 100;
/** One sample = 6 x int16 little-endian: ax ay az gx gy gz (raw MPU-6050 counts). */
export const SAMPLE_BYTES = 12;
export const ACCEL_LSB_PER_G = 4096; // +-8 g range
export const GYRO_LSB_PER_DPS = 16.4; // +-2000 deg/s range

export function decodeImu(bytes: Uint8Array): ImuData {
  const n = Math.floor(bytes.length / SAMPLE_BYTES);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, n * SAMPLE_BYTES);
  const make = () => new Float32Array(n);
  const accel = { x: make(), y: make(), z: make() };
  const gyro = { x: make(), y: make(), z: make() };
  for (let i = 0; i < n; i++) {
    const o = i * SAMPLE_BYTES;
    accel.x[i] = dv.getInt16(o, true) / ACCEL_LSB_PER_G;
    accel.y[i] = dv.getInt16(o + 2, true) / ACCEL_LSB_PER_G;
    accel.z[i] = dv.getInt16(o + 4, true) / ACCEL_LSB_PER_G;
    gyro.x[i] = dv.getInt16(o + 6, true) / GYRO_LSB_PER_DPS;
    gyro.y[i] = dv.getInt16(o + 8, true) / GYRO_LSB_PER_DPS;
    gyro.z[i] = dv.getInt16(o + 10, true) / GYRO_LSB_PER_DPS;
  }
  return { sampleRateHz: SAMPLE_RATE_HZ, sampleCount: n, accel, gyro };
}
