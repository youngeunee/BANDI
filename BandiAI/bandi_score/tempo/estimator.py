from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np


def estimate_bpm_from_array(
    y: np.ndarray,
    sr: int,
    *,
    hop_length: int = 512,
    bpm_min: float = 48.0,
    bpm_max: float = 220.0,
) -> float:
    """
    beat_track 단일 값은 절반/두 배 템포(옥타브)와 자주 혼동됩니다.
    동일 온셋 흐름에 대해 base, 2*base, base/2 후보를 두고,
    beat_track이 맞춘 박 프레임에서의 onset_strength 합으로 가장 잘 맞는 BPM을 고릅니다.
    """
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    tempo_arr, _ = librosa.beat.beat_track(
        onset_envelope=onset_env, sr=sr, hop_length=hop_length
    )
    base = float(np.asarray(tempo_arr).reshape(-1)[0])

    raw = (base, base * 2.0, base * 0.5)
    candidates = [float(t) for t in raw if bpm_min <= t <= bpm_max]
    if not candidates:
        candidates = [float(np.clip(base, bpm_min, bpm_max))]

    best_t = base
    best_score = -1.0
    for t in sorted(set(round(c, 3) for c in candidates)):
        _tempo, beat_frames = librosa.beat.beat_track(
            onset_envelope=onset_env,
            sr=sr,
            hop_length=hop_length,
            start_bpm=float(t),
            tightness=200,
        )
        if beat_frames is None or len(beat_frames) < 4:
            continue
        idx = np.clip(beat_frames.astype(int), 0, len(onset_env) - 1)
        score = float(np.sum(onset_env[idx]))
        if score > best_score:
            best_score = score
            best_t = float(t)

    if best_score < 0.0:
        return base
    return best_t


def estimate_bpm(wav_path: Path, *, sr: int = 22050, hop_length: int = 512) -> float:
    y, sr = librosa.load(str(wav_path), sr=sr, mono=True)
    return estimate_bpm_from_array(y, sr, hop_length=hop_length)
