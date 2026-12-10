"""
Download recorded swim sessions from a SwimTracker over Bluetooth to this PC.

Uses the same text protocol as the phone app (see src/device/DeviceLink.ts):
    LIST                   -> SESSIONS <n> / S <index> <samples> ... / END
    GET <idx> <off> <len>  -> DATA <idx> <off> <len> / <len raw bytes> / CRC <hex>

Usage (from the App folder):
    python tools/download_sessions.py            # download every session not saved yet
    python tools/download_sessions.py --list     # just show what is on the tracker
    python tools/download_sessions.py -s 2 5     # only sessions 2 and 5
    python tools/download_sessions.py --force    # re-download even if saved

Output (default folder data/raw/):
    session_03.csv   t_s, ax_g, ay_g, az_g, gx_dps, gy_dps, gz_dps   (100 Hz)
    session_03.bin   the exact bytes from the tracker (12 bytes per sample)
    sessions.csv     index, samples, duration_s for everything downloaded
    ../labels.csv    one row per session for you to fill in (stroke, laps,
                     strokes per lap as e.g. 10;11, pool)

Disconnect the phone app first: the tracker accepts one connection at a time.
Session numbers restart after an ERASE, so move old files away before erasing.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import re
import sys
import time
import zlib
from pathlib import Path

import numpy as np

NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
NUS_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"  # PC writes commands here
NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"  # tracker replies here
DEVICE_NAME = "SwimTracker"

SAMPLE_RATE_HZ = 100
SAMPLE_BYTES = 12  # ax ay az gx gy gz, int16 little-endian
ACCEL_LSB_PER_G = 4096.0
GYRO_LSB_PER_DPS = 16.4
GET_MAX_LEN = 1024
GET_RETRIES = 3

LABEL_COLUMNS = ["session", "stroke", "laps", "lap_strokes", "pool_length", "pool_unit", "notes"]


class DeviceError(Exception):
    pass


class TrackerLink:
    """Request/response on top of a byte stream. `write` sends a command; call
    `feed` with every notification received."""

    def __init__(self, write):
        self._write = write
        self._buf = bytearray()
        self._event = asyncio.Event()

    def feed(self, data: bytes) -> None:
        self._buf.extend(data)
        self._event.set()

    async def _wait(self, deadline: float) -> None:
        remaining = deadline - asyncio.get_running_loop().time()
        if remaining <= 0:
            raise TimeoutError
        self._event.clear()
        await asyncio.wait_for(self._event.wait(), remaining)

    async def _line(self, deadline: float) -> str:
        while True:
            nl = self._buf.find(b"\n")
            if nl >= 0:
                line = bytes(self._buf[:nl]).decode("latin-1").rstrip("\r")
                del self._buf[: nl + 1]
                m = re.search(r"ERR (.+)$", line)
                if m:
                    raise DeviceError(friendly_error(m.group(1)))
                return line
            await self._wait(deadline)

    async def _bytes(self, n: int, deadline: float) -> bytes:
        while len(self._buf) < n:
            await self._wait(deadline)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    async def _send(self, cmd: str, timeout: float) -> float:
        self._buf.clear()  # drop leftovers from earlier replies
        await self._write((cmd + "\n").encode("ascii"))
        return asyncio.get_running_loop().time() + timeout

    async def ping(self) -> None:
        deadline = await self._send("PING", 3)
        try:
            while "PONG" not in await self._line(deadline):
                pass
        except TimeoutError:
            raise DeviceError("No reply to PING: is the STM32 powered and wired to the XIAO?") from None

    async def list(self) -> list[tuple[int, int]]:
        deadline = await self._send("LIST", 5)
        try:
            while not re.search(r"SESSIONS (\d+)\s*$", await self._line(deadline)):
                pass
            sessions = []
            while True:
                line = (await self._line(deadline)).strip()
                if line == "END":
                    return sessions
                m = re.fullmatch(r"S (\d+) (\d+)", line)
                if m:
                    sessions.append((int(m.group(1)), int(m.group(2))))
        except TimeoutError:
            raise DeviceError("No reply to LIST") from None

    async def get(self, idx: int, offset: int, length: int) -> bytes:
        deadline = await self._send(f"GET {idx} {offset} {length}", 8)
        try:
            while True:
                m = re.search(r"DATA (\d+) (\d+) (\d+)\s*$", await self._line(deadline))
                if m and int(m.group(1)) == idx and int(m.group(2)) == offset:
                    n = int(m.group(3))
                    break
            data = await self._bytes(n, deadline)
            m = re.search(r"CRC ([0-9A-Fa-f]{8})", await self._line(deadline))
        except TimeoutError:
            raise DeviceError(f"Timed out on GET {idx} {offset} {length}") from None
        if not m:
            raise DeviceError("Garbled reply (no CRC line)")
        if int(m.group(1), 16) != zlib.crc32(data):  # same CRC-32 as the firmware
            raise DeviceError("CRC mismatch")
        return data

    async def download(self, idx: int, total: int, progress=None) -> bytes:
        out = bytearray()
        while len(out) < total:
            length = min(GET_MAX_LEN, total - len(out))
            for attempt in range(1, GET_RETRIES + 1):
                try:
                    chunk = await self.get(idx, len(out), length)
                    break
                except DeviceError as e:
                    retryable = "Timed out" in str(e) or "CRC" in str(e) or "Garbled" in str(e)
                    if not retryable or attempt == GET_RETRIES:
                        raise
                    print(f"\n  retrying chunk at {len(out)} ({e})", end="")
            if not chunk:
                raise DeviceError("Tracker sent an empty chunk")
            out.extend(chunk[: total - len(out)])
            if progress:
                progress(len(out), total)
        return bytes(out)


def friendly_error(reason: str) -> str:
    reason = reason.strip()
    if reason == "recording":
        return "The tracker is recording. Press its button to stop, then run this again."
    if reason == "bad index":
        return "That session is not on the tracker."
    return f"Tracker error: {reason}"


# ---------------------------------------------------------------- files

def decode(raw: bytes) -> np.ndarray:
    """(n, 7) array: t_s, ax, ay, az (g), gx, gy, gz (deg/s)."""
    counts = np.frombuffer(raw[: len(raw) // SAMPLE_BYTES * SAMPLE_BYTES], dtype="<i2").reshape(-1, 6)
    t = np.arange(len(counts)) / SAMPLE_RATE_HZ
    accel = counts[:, :3] / ACCEL_LSB_PER_G
    gyro = counts[:, 3:] / GYRO_LSB_PER_DPS
    return np.column_stack([t, accel, gyro])


def save_session(out_dir: Path, idx: int, raw: bytes) -> Path:
    (out_dir / f"session_{idx:02d}.bin").write_bytes(raw)
    csv_path = out_dir / f"session_{idx:02d}.csv"
    np.savetxt(
        csv_path,
        decode(raw),
        delimiter=",",
        fmt=["%.2f", "%.5f", "%.5f", "%.5f", "%.3f", "%.3f", "%.3f"],
        header="t_s,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps",
        comments="",
    )
    return csv_path


def read_manifest(path: Path) -> dict[int, int]:
    if not path.exists():
        return {}
    with path.open(newline="") as f:
        return {int(r["index"]): int(r["samples"]) for r in csv.DictReader(f)}


def write_manifest(path: Path, manifest: dict[int, int]) -> None:
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["index", "samples", "duration_s"])
        for idx in sorted(manifest):
            w.writerow([idx, manifest[idx], f"{manifest[idx] / SAMPLE_RATE_HZ:.2f}"])


def add_label_rows(path: Path, indices: list[int]) -> list[int]:
    """Append blank label rows for sessions not in labels.csv yet."""
    existing: set[int] = set()
    if path.exists():
        with path.open(newline="") as f:
            existing = {int(r["session"]) for r in csv.DictReader(f) if r.get("session", "").strip()}
    new = [i for i in indices if i not in existing]
    if new:
        write_header = not path.exists()
        with path.open("a", newline="") as f:
            w = csv.writer(f)
            if write_header:
                w.writerow(LABEL_COLUMNS)
            for i in new:
                w.writerow([i, "", "", "", "25", "yd", ""])
    return new


# ---------------------------------------------------------------- BLE

async def find_tracker(address: str | None, timeout: float):
    from bleak import BleakScanner

    if address:
        return address
    print(f"Scanning for {DEVICE_NAME} ({timeout:.0f} s)...")

    def match(device, adv) -> bool:
        uuids = [u.lower() for u in (adv.service_uuids or [])]
        return NUS_SERVICE in uuids or (adv.local_name or device.name) == DEVICE_NAME

    device = await BleakScanner.find_device_by_filter(match, timeout=timeout)
    if device is None:
        raise DeviceError(
            "SwimTracker not found. Is it powered on, nearby, and disconnected from the phone app?"
        )
    print(f"Found {device.name or DEVICE_NAME} ({device.address})")
    return device


def progress_bar(prefix: str, started: float):
    def show(done: int, total: int) -> None:
        frac = done / total if total else 1
        rate = done / max(time.monotonic() - started, 1e-6) / 1024
        bar = "#" * int(frac * 30)
        print(f"\r{prefix} [{bar:<30}] {done / 1024:7.1f}/{total / 1024:.1f} KB  {rate:4.1f} KB/s", end="", flush=True)

    return show


async def run(args) -> int:
    from bleak import BleakClient

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "sessions.csv"
    labels_path = Path(args.labels) if args.labels else out_dir.parent / "labels.csv"

    target = await find_tracker(args.address, args.scan_timeout)
    async with BleakClient(target, timeout=20) as client:
        print(f"Connected (MTU {client.mtu_size})")
        link = TrackerLink(lambda data: client.write_gatt_char(NUS_RX, data, response=True))
        await client.start_notify(NUS_TX, lambda _char, data: link.feed(bytes(data)))

        await link.ping()
        sessions = await link.list()
        if not sessions:
            print("No sessions on the tracker.")
            return 0
        print(f"\n{len(sessions)} session(s) on the tracker:")
        manifest = read_manifest(manifest_path)
        for idx, samples in sessions:
            saved = "saved" if manifest.get(idx) == samples else ""
            print(f"  {idx:3d}  {samples:8d} samples  {samples / SAMPLE_RATE_HZ:7.1f} s  {saved}")
        if args.list:
            return 0

        wanted = set(args.sessions or [i for i, _ in sessions])
        missing = wanted - {i for i, _ in sessions}
        if missing:
            print(f"Not on the tracker: {sorted(missing)}")
        todo = [
            (i, n) for i, n in sessions if i in wanted and (args.force or manifest.get(i) != n)
        ]
        if not todo:
            print("\nEverything requested is already downloaded (use --force to redo).")
        total_kb = sum(n for _, n in todo) * SAMPLE_BYTES / 1024
        if todo:
            print(f"\nDownloading {len(todo)} session(s), {total_kb:.0f} KB...")

        for idx, samples in todo:
            started = time.monotonic()
            raw = await link.download(idx, samples * SAMPLE_BYTES, progress_bar(f"  session {idx:2d}", started))
            path = save_session(out_dir, idx, raw)
            manifest[idx] = samples
            write_manifest(manifest_path, manifest)  # after each session, so a crash keeps progress
            print(f"  -> {path}  ({time.monotonic() - started:.0f} s)")

    new_labels = add_label_rows(labels_path, sorted(manifest))
    if new_labels:
        print(f"\nAdded sessions {new_labels} to {labels_path}: fill in stroke, laps and pool length.")
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="Download SwimTracker sessions over Bluetooth.")
    p.add_argument("-s", "--sessions", type=int, nargs="+", help="session numbers (default: all)")
    p.add_argument("--list", action="store_true", help="only list sessions on the tracker")
    p.add_argument("--force", action="store_true", help="re-download sessions already saved")
    p.add_argument("--out", default="data/raw", help="output folder (default: data/raw)")
    p.add_argument("--labels", help="labels file (default: <out>/../labels.csv)")
    p.add_argument("--address", help="Bluetooth address to skip scanning")
    p.add_argument("--scan-timeout", type=float, default=10)
    args = p.parse_args()
    try:
        return asyncio.run(run(args))
    except DeviceError as e:
        print(f"\nError: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped. Finished sessions are saved; run again to continue.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
