import { ByteQueue, crc32, describeBytes } from './bytes';

/**
 * Text command protocol of the STM32 firmware, carried over the Nordic UART
 * Service by the XIAO bridge (phone -> RX -> UART, UART -> TX notifications).
 *
 *   PING                  -> PONG
 *   ERASE                 -> ERASING, then ERASED when the whole chip is wiped
 *   LIST                  -> SESSIONS <n>, then "S <index> <sampleCount>" per session, then END
 *   GET <idx> <off> <len> -> DATA <idx> <off> <len>, <len raw bytes>, CRC <8 hex digits>
 *   any error             -> ERR <reason>
 *
 * GET returns at most 1024 bytes. Lines end with \r\n.
 */

export const GET_MAX_LEN = 1024;
const GET_RETRIES = 3;

export class DeviceError extends Error {}

export interface SessionEntry {
  index: number; // 1-based, as on the device
  sampleCount: number;
}

export interface DownloadOptions {
  onProgress?: (receivedBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
}

type Parser<T> = (q: ByteQueue) => T | undefined;

export type LinkLogDir = 'out' | 'in' | 'info' | 'error';

function friendlyError(reason: string): string {
  switch (reason.trim()) {
    case 'recording':
      return 'SwimTracker is recording. Press its button to stop recording, then try again.';
    case 'bad index':
      return 'That session is no longer on the device. Pull down to refresh the list.';
    case 'unknown':
      return 'The tracker did not understand the command. Is the firmware up to date?';
    default:
      return `Device error: ${reason}`;
  }
}

function throwIfErr(line: string) {
  const m = /ERR (.+)$/.exec(line);
  if (m) throw new DeviceError(friendlyError(m[1]));
}

export class DeviceLink {
  private q = new ByteQueue();
  private active: { onBytes: (b: Uint8Array) => void; fail: (e: Error) => void } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private closed = false;
  private unsubscribe: () => void;

  constructor(
    private write: (text: string) => Promise<void>,
    subscribe: (listener: (bytes: Uint8Array) => void) => () => void,
    private log: (dir: LinkLogDir, text: string) => void = () => {},
  ) {
    this.unsubscribe = subscribe((bytes) => {
      if (!this.active) {
        this.log('in', `${bytes.length} B (no command waiting) "${describeBytes(bytes)}"`);
        return;
      }
      this.active.onBytes(bytes);
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe();
    this.active?.fail(new DeviceError('Disconnected from SwimTracker.'));
  }

  /** Send one command and parse its reply. Commands run one at a time. */
  private request<T>(
    cmd: string,
    parse: Parser<T>,
    timeoutMs: number,
    onReceived?: (totalBytes: number) => void,
  ): Promise<T> {
    const run = () =>
      new Promise<T>((resolve, reject) => {
        if (this.closed) {
          reject(new DeviceError('Not connected to SwimTracker.'));
          return;
        }
        let done = false;
        let received = 0;
        let head = new Uint8Array(0); // first bytes of the reply, for diagnostics
        const startedAt = Date.now();
        const finish = (fn: () => void, outcome: string) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          this.active = null;
          this.log(
            outcome === 'ok' ? 'info' : 'error',
            `${cmd}: ${outcome} (${received} B in ${Date.now() - startedAt} ms)`,
          );
          fn();
        };
        const timer = setTimeout(() => {
          const got =
            received === 0
              ? 'Nothing came back. Is the STM32 powered and wired to the XIAO?'
              : `Got ${received} bytes, starting "${describeBytes(head, 48)}".`;
          finish(
            () => reject(new DeviceError(`SwimTracker did not answer ${cmd.split(' ')[0]} in time. ${got}`)),
            'timeout',
          );
        }, timeoutMs);
        this.q.clear(); // drop leftovers from earlier replies
        this.active = {
          onBytes: (bytes) => {
            received += bytes.length;
            this.log('in', `${bytes.length} B "${describeBytes(bytes)}"`);
            if (head.length < 48) {
              const h = new Uint8Array(head.length + bytes.length);
              h.set(head);
              h.set(bytes, head.length);
              head = h.subarray(0, 48);
            }
            onReceived?.(received);
            this.q.push(bytes);
            try {
              const result = parse(this.q);
              if (result !== undefined) finish(() => resolve(result), 'ok');
            } catch (e) {
              finish(() => reject(e), `error: ${e instanceof Error ? e.message : e}`);
            }
          },
          fail: (e) => finish(() => reject(e), `failed: ${e.message}`),
        };
        this.log('out', cmd);
        this.write(`${cmd}\n`).then(
          () => this.log('info', 'write ok'),
          (e) =>
          finish(
            () => reject(new DeviceError(`Could not send to SwimTracker: ${e?.message ?? e}`)),
            `write failed: ${e?.message ?? e}`,
          ),
        );
      });
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  /**
   * Debugging: send any text without waiting for a reply. Replies show up in the
   * log as "no command waiting". Runs after any command in progress.
   */
  sendRaw(text: string): Promise<void> {
    const run = async () => {
      if (this.closed) throw new DeviceError('Not connected to SwimTracker.');
      this.log('out', `${text} (manual)`);
      try {
        await this.write(`${text}\n`);
        this.log('info', 'write ok');
      } catch (e) {
        this.log('error', `write failed: ${e instanceof Error ? e.message : e}`);
        throw e;
      }
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  /** Wipe every session on the tracker. The chip erase can take a few minutes. */
  erase(): Promise<void> {
    return this.request(
      'ERASE',
      (q) => {
        let line;
        while ((line = q.readLine()) !== null) {
          throwIfErr(line);
          if (/ERASED\s*$/.test(line)) return true;
        }
        return undefined;
      },
      240_000, // firmware itself waits up to 200 s for the chip
    ).then(() => {});
  }

  ping(): Promise<void> {
    return this.request(
      'PING',
      (q) => {
        let line;
        while ((line = q.readLine()) !== null) {
          throwIfErr(line);
          if (line.includes('PONG')) return true;
        }
        return undefined;
      },
      3000,
    ).then(() => {});
  }

  list(): Promise<SessionEntry[]> {
    const entries: SessionEntry[] = [];
    let started = false;
    return this.request(
      'LIST',
      (q) => {
        let line;
        while ((line = q.readLine()) !== null) {
          throwIfErr(line);
          let m;
          if ((m = /SESSIONS (\d+)\s*$/.exec(line))) {
            started = true;
            entries.length = 0;
          } else if (started && (m = /^S (\d+) (\d+)\s*$/.exec(line))) {
            entries.push({ index: Number(m[1]), sampleCount: Number(m[2]) });
          } else if (started && /^END\s*$/.test(line)) {
            return entries;
          }
        }
        return undefined;
      },
      5000,
    );
  }

  /** One GET. Resolves with the bytes after checking the CRC. */
  get(
    index: number,
    offset: number,
    len: number,
    onReceived?: (bytes: number) => void,
  ): Promise<Uint8Array> {
    let dataLen: number | null = null;
    let data: Uint8Array | null = null;
    return this.request(
      `GET ${index} ${offset} ${len}`,
      (q) => {
        while (dataLen === null) {
          const line = q.readLine();
          if (line === null) return undefined;
          throwIfErr(line);
          const m = /DATA (\d+) (\d+) (\d+)\s*$/.exec(line);
          if (m && Number(m[1]) === index && Number(m[2]) === offset) dataLen = Number(m[3]);
        }
        if (data === null) {
          data = q.readBytes(dataLen);
          if (data === null) return undefined;
        }
        const line = q.readLine();
        if (line === null) return undefined;
        const m = /CRC ([0-9A-Fa-f]{8})/.exec(line);
        if (!m) throw new DeviceError('Garbled reply from SwimTracker (no CRC).');
        if (parseInt(m[1], 16) !== crc32(data)) throw new DeviceError('Data CRC mismatch.');
        return data;
      },
      8000,
      onReceived,
    );
  }

  /** Download a whole session's raw bytes in GET-sized chunks, retrying bad chunks. */
  async download(index: number, totalBytes: number, opts: DownloadOptions = {}): Promise<Uint8Array> {
    const out = new Uint8Array(totalBytes);
    let offset = 0;
    opts.onProgress?.(0, totalBytes);
    while (offset < totalBytes) {
      if (opts.signal?.aborted) throw new DeviceError('Download cancelled.');
      const len = Math.min(GET_MAX_LEN, totalBytes - offset);
      let chunk: Uint8Array | null = null;
      for (let attempt = 1; !chunk; attempt++) {
        try {
          chunk = await this.get(index, offset, len, (n) =>
            // live progress inside a chunk (reply header bytes make this approximate)
            opts.onProgress?.(offset + Math.min(n, len), totalBytes),
          );
        } catch (e) {
          const retryable = e instanceof DeviceError && /CRC|did not answer|Garbled/.test(e.message);
          if (!retryable || attempt >= GET_RETRIES || this.closed) throw e;
          this.log('error', `retrying chunk at ${offset} (attempt ${attempt + 1})`);
        }
      }
      if (chunk.length === 0) throw new DeviceError('SwimTracker sent an empty chunk.');
      out.set(chunk.subarray(0, totalBytes - offset), offset);
      offset += chunk.length;
      opts.onProgress?.(Math.min(offset, totalBytes), totalBytes);
    }
    return out;
  }
}
