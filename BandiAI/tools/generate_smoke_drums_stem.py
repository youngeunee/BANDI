"""로컬 스모크: 짧은 4/4 록 그루브 WAV → htdemucs/<이름>/drums.wav (전사 파이프라인 입력용)."""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import soundfile as sf


def _kick(sr: int) -> np.ndarray:
    d = int(0.05 * sr)
    t = np.linspace(0, 1, d, endpoint=False)
    env = (np.sin(np.pi * t) ** 2).astype(np.float32)
    ph = 2 * np.pi * 55.0 * np.arange(d, dtype=np.float64) / sr
    return (0.85 * env * np.sin(ph).astype(np.float32)).astype(np.float32)


def _snare(sr: int) -> np.ndarray:
    d = int(0.09 * sr)
    rng = np.random.default_rng(0)
    n = rng.standard_normal(d).astype(np.float32)
    t = np.arange(d, dtype=np.float32)
    env = np.exp(-t / max(1.0, 0.018 * sr)).astype(np.float32)
    return (0.4 * env * n).astype(np.float32)


def _hh(sr: int) -> np.ndarray:
    d = max(8, int(0.012 * sr))
    t = np.linspace(0, 1, d, endpoint=False, dtype=np.float64)
    env = (np.sin(np.pi * t) ** 2).astype(np.float32)
    ph = 2 * np.pi * 9000.0 * np.arange(d, dtype=np.float64) / sr
    return (0.14 * env * np.sin(ph).astype(np.float32)).astype(np.float32)


def build_groove(*, sr: int, bpm: float, n_bars: int) -> np.ndarray:
    spq = 60.0 / bpm
    total = int(sr * (n_bars * 4 * spq)) + 500
    y = np.zeros(total, dtype=np.float32)

    def add(t_sec: float, sig: np.ndarray) -> None:
        i0 = int(t_sec * sr)
        i1 = min(i0 + len(sig), total)
        if i1 > i0:
            y[i0:i1] += sig[: i1 - i0]

    for bar in range(n_bars):
        base = bar * 4 * spq
        for k in range(8):
            add(base + k * 0.5 * spq, _hh(sr))
        for beat in (0, 2):
            add(base + beat * spq, _kick(sr))
        for beat in (1, 3):
            add(base + beat * spq, _snare(sr))

    peak = float(np.max(np.abs(y))) + 1e-9
    y *= 0.99 / peak
    return y


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--name", default="smoke_test", help="스템 폴더 이름 (htdemucs/<name>/)")
    p.add_argument("--out-root", type=Path, required=True, help="Demucs 상위 폴더 (htdemucs 생성)")
    p.add_argument("--bpm", type=float, default=120.0)
    p.add_argument("--bars", type=int, default=4)
    args = p.parse_args()

    sr = 22050
    y = build_groove(sr=sr, bpm=float(args.bpm), n_bars=int(args.bars))
    stem_dir = args.out_root.resolve() / "htdemucs" / args.name
    stem_dir.mkdir(parents=True, exist_ok=True)
    out_wav = stem_dir / "drums.wav"
    sf.write(str(out_wav), y, sr, subtype="PCM_16")
    print(out_wav)


if __name__ == "__main__":
    main()
