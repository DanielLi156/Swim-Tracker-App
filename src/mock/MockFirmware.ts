import { asciiToBytes, crc32 } from '../device/bytes';
import { GET_MAX_LEN } from '../device/DeviceLink';
import { ACCEL_LSB_PER_G, GYRO_LSB_PER_DPS, SAMPLE_BYTES, SAMPLE_RATE_HZ } from '../device/imu';

/**
 * Pretends to be the STM32 firmware behind the XIAO bridge: answers PING, LIST
 * and GET exactly like main.c, with synthetic swim-like IMU data, and streams
 * replies back in 20-byte notifications like the XIAO does.
 */

const SESSION_SECONDS = [95, 240, 610];
const NOTIFY_LEN = 20;
const CHUNKS_PER_TICK = 40; // 40 x 20 bytes every 10 ms = ~80 KB/s (the real link is slower)

function sampleBytes(session: number, from: number, count: number): Uint8Array {
  const out = new Uint8Array(count * SAMPLE_BYTES);
  const dv = new DataView(out.buffer);
  const strokeHz = 0.55 + session * 0.05;
  for (let k = 0; k < count; k++) {
    const t = (from + k) / SAMPLE_RATE_HZ;
    const phase = 2 * Math.PI * strokeHz * t;
    const turn = t % 22 < 1.2 ? Math.sin((Math.PI * (t % 22)) / 1.2) : 0; // wall turn every 22 s
    const noise = Math.sin(t * 37.1 + session) * 0.05 + Math.sin(t * 91.7) * 0.03;
    const a = [
      0.15 + 0.8 * Math.sin(phase) + 2.5 * turn + noise,
      0.4 * Math.sin(2 * phase + 1) + noise,
      -0.95 + 0.25 * Math.cos(phase) - 1.5 * turn + noise,
    ];
    const g = [
      140 * Math.sin(phase + 0.6) + 40 * noise,
      45 * Math.sin(2 * phase) + 400 * turn,
      30 * Math.cos(phase) + 20 * noise,
    ];
    const o = k * SAMPLE_BYTES;
    for (let i = 0; i < 3; i++) {
      dv.setInt16(o + i * 2, clamp(Math.round(a[i] * ACCEL_LSB_PER_G)), true);
      dv.setInt16(o + 6 + i * 2, clamp(Math.round(g[i] * GYRO_LSB_PER_DPS)), true);
    }
  }
  return out;
}

const clamp = (v: number) => Math.max(-32768, Math.min(32767, v));

export class MockFirmware {
  private outbox: Uint8Array[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private lineBuf = '';
  private sampleCounts = SESSION_SECONDS.map((s) => s * SAMPLE_RATE_HZ);

  constructor(private emit: (bytes: Uint8Array) => void) {}

  /** Bytes written by the phone to RX. */
  receive(text: string) {
    this.lineBuf += text;
    let nl;
    while ((nl = this.lineBuf.search(/[\r\n]/)) >= 0) {
      const cmd = this.lineBuf.slice(0, nl).trim();
      this.lineBuf = this.lineBuf.slice(nl + 1);
      if (cmd) this.handle(cmd);
    }
  }

  stop() {
    this.outbox = [];
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private handle(cmd: string) {
    if (cmd === 'PING') return this.sendText('PONG\r\n');
    if (cmd === 'LIST') {
      let s = `SESSIONS ${this.sampleCounts.length}\r\n`;
      this.sampleCounts.forEach((c, i) => (s += `S ${i + 1} ${c}\r\n`));
      return this.sendText(s + 'END\r\n');
    }
    if (cmd.startsWith('GET ')) return this.handleGet(cmd.slice(4));
    this.sendText('ERR unknown\r\n');
  }

  private handleGet(args: string) {
    const parts = args.trim().split(/\s+/).map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return this.sendText('ERR bad args\r\n');
    const [idx, offset] = parts;
    let len = parts[2];
    const count = this.sampleCounts[idx - 1];
    if (!count) return this.sendText('ERR bad index\r\n');
    const total = count * SAMPLE_BYTES;
    if (offset >= total) return this.sendText('ERR bad offset\r\n');
    len = Math.min(len, GET_MAX_LEN, total - offset);

    const first = Math.floor(offset / SAMPLE_BYTES);
    const last = Math.ceil((offset + len) / SAMPLE_BYTES);
    const span = sampleBytes(idx, first, last - first);
    const data = span.slice(offset - first * SAMPLE_BYTES, offset - first * SAMPLE_BYTES + len);

    this.sendText(`DATA ${idx} ${offset} ${len}\r\n`);
    this.send(data);
    this.sendText(`CRC ${crc32(data).toString(16).toUpperCase().padStart(8, '0')}\r\n`);
  }

  private sendText(s: string) {
    this.send(asciiToBytes(s));
  }

  private send(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i += NOTIFY_LEN) this.outbox.push(bytes.slice(i, i + NOTIFY_LEN));
    if (!this.timer) {
      this.timer = setInterval(() => {
        for (let n = 0; n < CHUNKS_PER_TICK && this.outbox.length; n++) this.emit(this.outbox.shift()!);
        if (!this.outbox.length) this.stop();
      }, 10);
    }
  }
}
