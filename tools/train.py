"""
Train the stroke classifier from data/windows.npz and export it for the app.

    python tools/make_windows.py
    python tools/train.py

Each 3 s window is reduced to 10 numbers (tilt, shaking, rhythm), then a
logistic regression learns stroke type. Accuracy is measured on whole swims the
model has not seen, because overlapping windows of one swim are near copies.

features() and is_swimming() must stay identical to src/analysis/features.ts.
Check with: node tools/evaluate.cjs
"""

import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import LeaveOneGroupOut, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

FS = 100
FREQS = np.arange(3, 21) / 10  # rhythm search, 0.3 to 2.0 Hz
MAX_TILT_G = 0.5  # mean ay above this = standing upright (ay is the body's long axis)
MIN_GYRO_STD = 15  # deg/s, below this = gliding or resting
TURN_DPS = 125  # 0.5 s average pitch/yaw rate above this = flip or open turn
NAMES = ["mean_ax", "mean_ay", "mean_az", "std_ax", "std_ay", "std_az",
         "log_std_gx", "log_std_gy", "log_std_gz", "rhythm_hz"]


def rhythm_hz(w):
    """Strongest frequency in pitch + roll."""
    g = w[:, 3:5] - w[:, 3:5].mean(0)
    t = np.arange(len(w)) / FS
    basis = np.exp(-2j * np.pi * FREQS[:, None] * t)
    return FREQS[(np.abs(basis @ g) ** 2).sum(1).argmax()]


def features(w):
    s = w.std(0)
    return np.concatenate([w[:, :3].mean(0), s[:3], np.log(s[3:] + 1), [rhythm_hz(w)]])


def turn_rate(w):
    k = np.ones(FS // 2) / (FS // 2)
    return np.hypot(np.convolve(w[:, 3], k, "valid"), np.convolve(w[:, 5], k, "valid")).max()


def is_swimming(w):
    gyro_std = np.sqrt((w[:, 3:].std(0) ** 2).sum())
    return abs(w[:, 1].mean()) < MAX_TILT_G and gyro_std > MIN_GYRO_STD and turn_rate(w) < TURN_DPS


def main():
    d = np.load("data/windows.npz")
    W = d["X"].astype(float)
    keep = np.array([is_swimming(w) for w in W])
    X = np.array([features(w) for w in W[keep]])
    y, session = d["y"][keep], d["session"][keep]
    classes = sorted(set(y))
    print(f"{keep.sum()} of {len(W)} windows used (the rest are turns, glides or standing)\n")

    model = make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=5000))
    pred = cross_val_predict(model, X, y, groups=session, cv=LeaveOneGroupOut())
    print("Testing on swims held out of training:")
    print(f"  windows correct: {(pred == y).sum()}/{len(y)} = {(pred == y).mean():.1%}")
    ok = 0
    for s in sorted(set(session)):
        p, true = pred[session == s], y[session == s][0]
        vote = max(classes, key=lambda c: (p == c).sum())
        ok += vote == true
        print(f"  session {s}: {true:<12} -> {vote:<12} {(p == true).mean():.0%} of {len(p)} windows")
    print(f"  swims correct: {ok}/{len(set(session))}\n")
    print("Confusion (rows true, columns predicted):", classes)
    print(confusion_matrix(y, pred, labels=classes))

    model.fit(X, y)
    sc, lr = model[0], model[1]
    out = Path("src/analysis/model.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({
        "classes": lr.classes_.tolist(), "features": NAMES,
        "mean": sc.mean_.tolist(), "scale": sc.scale_.tolist(),
        "coef": lr.coef_.tolist(), "intercept": lr.intercept_.tolist(),
    }, indent=1) + "\n")
    print(f"\nSaved {out}")


if __name__ == "__main__":
    main()
