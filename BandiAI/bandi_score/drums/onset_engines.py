"""드럼 전용 통합 온셋 검출 (GPU 불필요).

- ``superflux``: 멜 스펙트럼 + 주파수축 최대 필터 + 양의 차분 합 (SuperFlux 계열, 간소화).
- ``madmom``: CPJKU madmom ``CNNOnsetProcessor`` (선택). Windows 에서 pip 빌드가 어려울 수 있음.

통합 온셋은 각 타격 후보 시점에서 저·중·고 대역 에너지로 악기를 나누도록 ``transcriber`` 에서
동일한 프레임 배열을 kick/snare/hh/crash/tom 검출에 재사용한다.
"""

from __future__ import annotations

from typing import Literal

import librosa
import numpy as np
from scipy.ndimage import maximum_filter1d

BackendId = Literal["superflux", "madmom"]


def superflux_onset_envelope(
    y: np.ndarray,
    *,
    sr: int,
    hop_length: int = 512,
    n_fft: int = 2048,
    maxfilt_bins: int = 3,
) -> np.ndarray:
    mag = np.abs(librosa.stft(np.asarray(y, dtype=np.float32), n_fft=n_fft, hop_length=hop_length))
    mag = np.log1p(mag)
    width = max(1, int(maxfilt_bins) | 1)
    mag_mx = maximum_filter1d(mag, size=width, axis=0, mode="nearest")
    diff = np.maximum(mag_mx[:, 1:] - mag_mx[:, :-1], 0.0)
    flux = np.sum(diff, axis=0).astype(np.float64)
    return np.concatenate([[0.0], flux])


def superflux_peak_frames(
    y: np.ndarray,
    *,
    sr: int,
    hop_length: int = 512,
    delta: float = 0.045,
    wait_ms: float = 28.0,
) -> np.ndarray:
    env = superflux_onset_envelope(y, sr=sr, hop_length=hop_length)
    env_max = float(np.max(env)) + 1e-12
    env_norm = (env / env_max).astype(np.float64)
    frames = librosa.onset.onset_detect(
        onset_envelope=env_norm,
        sr=sr,
        hop_length=hop_length,
        units="frames",
        backtrack=True,
        delta=float(delta),
        wait=int(max(1, round(wait_ms / 1000.0 * sr / hop_length))),
    )
    return np.asarray(frames, dtype=np.int64)


def madmom_cnn_peak_frames_try(
    y: np.ndarray,
    *,
    sr: int,
    hop_length: int = 512,
    threshold: float = 0.35,
) -> np.ndarray | None:
    try:
        from madmom.features.onsets import CNNOnsetProcessor
    except ImportError:
        return None
    try:
        from madmom.features.onsets import OnsetPeakPickingProcessor as PeakPick
    except ImportError:
        try:
            from madmom.features.onsets import PeakPickingProcessor as PeakPick
        except ImportError:
            return None

    try:
        y44 = librosa.resample(np.asarray(y, dtype=np.float32), orig_sr=sr, target_sr=44100)
        proc = CNNOnsetProcessor()
        act = proc(y44)
        peak = PeakPick(threshold=float(threshold))
        times_sec = peak(act)
        if times_sec is None:
            return None
        t = np.asarray(times_sec, dtype=np.float64).reshape(-1)
        frames = librosa.time_to_frames(t, sr=sr, hop_length=hop_length)
        frames = np.unique(np.clip(frames.astype(np.int64), 0, 10**9))
        return frames
    except Exception:
        return None


def drum_unified_onset_frames(
    perc_audio: np.ndarray,
    *,
    sr: int,
    hop_length: int = 512,
    backend: BackendId = "superflux",
    superflux_delta: float = 0.045,
    madmom_threshold: float = 0.35,
) -> np.ndarray:
    if backend == "madmom":
        mf = madmom_cnn_peak_frames_try(
            perc_audio, sr=sr, hop_length=hop_length, threshold=madmom_threshold
        )
        if mf is not None and mf.size > 0:
            return mf
    return superflux_peak_frames(perc_audio, sr=sr, hop_length=hop_length, delta=superflux_delta)
