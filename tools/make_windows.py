"""
Cut labelled SwimTracker recordings into overlapping windows for training.

Each window is WINDOW_S seconds long and a new one starts every HOP_S seconds
(3 s windows overlapping by 2 s by default). Every window gets the stroke label
of the session it came from. Sessions without a stroke in labels.csv are skipped.

Usage (from the App folder):
    python tools/make_windows.py
    python tools/make_windows.py --window 3 --hop 1

Reads:
    data/labels.csv            session, stroke, ...
    data/raw/session_NN.csv    t_s, ax_g, ay_g, az_g, gx_dps, gy_dps, gz_dps (100 Hz)
Writes:
    data/windows.npz           X: (n_windows, samples, 6) float32  [ax ay az gx gy gz]
                               y: stroke per window, session: session per window,
                               start_s: window start time in its session
    data/windows.csv           one row per window: window, session, stroke, start_s,
                               end_s, accel_std_g, gyro_std_dps (motion level)
"""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

import numpy as np

SAMPLE_RATE_HZ = 100
CHANNELS = ["ax_g", "ay_g", "az_g", "gx_dps", "gy_dps", "gz_dps"]


def load_labels(path: Path) -> dict[int, str]:
    with path.open(newline="") as f:
        return {
            int(r["session"]): r["stroke"].strip().lower()
            for r in csv.DictReader(f)
            if r.get("session", "").strip() and r.get("stroke", "").strip()
        }


def load_session(raw_dir: Path, session: int) -> np.ndarray:
    path = raw_dir / f"session_{session:02d}.csv"
    with path.open(newline="") as f:
        header = f.readline().strip().split(",")
    if header[1:] != CHANNELS:
        raise ValueError(f"{path}: unexpected columns {header}")
    return np.loadtxt(path, delimiter=",", skiprows=1, dtype=np.float32)[:, 1:]  # drop t_s


def cut_windows(data: np.ndarray, win: int, hop: int) -> list[int]:
    """Start indices of every full window."""
    return list(range(0, len(data) - win + 1, hop))


def main() -> int:
    p = argparse.ArgumentParser(description="Cut labelled recordings into overlapping windows.")
    p.add_argument("--window", type=float, default=3.0, help="window length in seconds (default 3)")
    p.add_argument("--hop", type=float, default=1.0, help="seconds between window starts (default 1)")
    p.add_argument("--data", default="data", help="data folder (default: data)")
    args = p.parse_args()

    data_dir = Path(args.data)
    win = round(args.window * SAMPLE_RATE_HZ)
    hop = round(args.hop * SAMPLE_RATE_HZ)
    if win <= 0 or hop <= 0:
        print("Window and hop must be positive.", file=sys.stderr)
        return 1

    labels = load_labels(data_dir / "labels.csv")
    if not labels:
        print(f"No labelled sessions in {data_dir / 'labels.csv'}.", file=sys.stderr)
        return 1

    X, y, sessions, starts, rows = [], [], [], [], []
    print(f"{args.window:g} s windows, new one every {args.hop:g} s "
          f"(overlap {args.window - args.hop:g} s)\n")
    for session, stroke in sorted(labels.items()):
        try:
            data = load_session(data_dir / "raw", session)
        except FileNotFoundError:
            print(f"  session {session}: no recording in {data_dir / 'raw'}, skipped")
            continue
        idx = cut_windows(data, win, hop)
        for i in idx:
            w = data[i : i + win]
            X.append(w)
            y.append(stroke)
            sessions.append(session)
            starts.append(i / SAMPLE_RATE_HZ)
            rows.append([
                len(rows), session, stroke, f"{i / SAMPLE_RATE_HZ:.2f}", f"{(i + win) / SAMPLE_RATE_HZ:.2f}",
                f"{np.linalg.norm(w[:, :3], axis=1).std():.4f}",
                f"{np.linalg.norm(w[:, 3:], axis=1).std():.2f}",
            ])
        dropped = (len(data) - (idx[-1] + win)) / SAMPLE_RATE_HZ if idx else len(data) / SAMPLE_RATE_HZ
        print(f"  session {session:3d}  {stroke:<12} {len(data) / SAMPLE_RATE_HZ:6.1f} s  "
              f"-> {len(idx):3d} windows  (last {dropped:.2f} s unused)")

    if not X:
        print("No windows made.", file=sys.stderr)
        return 1

    np.savez_compressed(
        data_dir / "windows.npz",
        X=np.stack(X).astype(np.float32),
        y=np.array(y),
        session=np.array(sessions),
        start_s=np.array(starts, dtype=np.float32),
        channels=np.array(CHANNELS),
        sample_rate_hz=SAMPLE_RATE_HZ,
        window_s=args.window,
        hop_s=args.hop,
    )
    with (data_dir / "windows.csv").open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["window", "session", "stroke", "start_s", "end_s", "accel_std_g", "gyro_std_dps"])
        w.writerows(rows)

    print(f"\n{len(X)} windows of {win} samples x 6 channels")
    for stroke in sorted(set(y)):
        n = y.count(stroke)
        print(f"  {stroke:<12} {n:4d} windows from {len(set(s for s, t in zip(sessions, y) if t == stroke))} session(s)")
    print(f"\nSaved {data_dir / 'windows.npz'} and {data_dir / 'windows.csv'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
