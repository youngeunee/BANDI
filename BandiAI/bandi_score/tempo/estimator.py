from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np


def _tempo_histogram_peaks(
    onset_env: np.ndarray,
    sr: int,
    *,
    hop_length: int,
    bpm_min: float,
    bpm_max: float,
    bins: int = 120,
) -> tuple[list[tuple[float, int]], np.ndarray]:
    tempos = librosa.feature.tempo(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
        aggregate=None,
    )
    vals = np.asarray(tempos, dtype=float).reshape(-1)
    vals = vals[np.isfinite(vals)]
    vals = vals[(vals >= bpm_min) & (vals <= bpm_max)]
    if vals.size == 0:
        return [], vals
    hist, edges = np.histogram(vals, bins=bins, range=(bpm_min, bpm_max))
    idx = np.argsort(hist)[::-1]
    peaks: list[tuple[float, int]] = []
    for i in idx[:12]:
        center = float((edges[int(i)] + edges[int(i) + 1]) * 0.5)
        peaks.append((center, int(hist[int(i)])))
    return peaks, vals


def estimate_bpm_from_array(
    y: np.ndarray,
    sr: int,
    *,
    hop_length: int = 512,
    bpm_min: float = 48.0,
    bpm_max: float = 220.0,
    prefer_double_below: float = 100.0,
    double_score_ratio: float = 0.82,
) -> float:
    """
    beat_track 단일 값은 절반/두 배 템포(옥타브)와 자주 혼동됩니다.
    librosa가 준 템포 후보(복수일 수 있음)마다 base / 2*base / base/2 를 넓혀 두고,
    박 프레임에서의 onset_strength **평균**(박당 강도)이 가장 큰 BPM을 고릅니다.
    (합만 쓰면 박이 두 배로 잡힐수록 점수만 커져 2배 템포로 치우칩니다.)
    """
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    tempo_arr, _ = librosa.beat.beat_track(
        onset_envelope=onset_env, sr=sr, hop_length=hop_length
    )
    bases = np.atleast_1d(np.asarray(tempo_arr, dtype=float).reshape(-1))
    if bases.size == 0:
        bases = np.array([120.0], dtype=float)

    seeds: list[float] = []
    for b in bases:
        bb = float(b)
        for mul in (1.0, 2.0, 0.5):
            t = bb * mul
            if bpm_min <= t <= bpm_max:
                seeds.append(float(t))
    if not seeds:
        seeds = [float(np.clip(float(bases[0]), bpm_min, bpm_max))]

    # 기존 beat_track 옥타브 후보(base, 2x, 0.5x)만으로는
    # 125 같은 "중간 템포"를 아예 후보군에 못 넣는 문제가 있어
    # tempo curve 히스토그램 피크를 추가 후보로 포함한다.
    peaks, _tempo_vals = _tempo_histogram_peaks(
        onset_env,
        sr,
        hop_length=hop_length,
        bpm_min=bpm_min,
        bpm_max=bpm_max,
    )
    for center, cnt in peaks:
        if cnt <= 0:
            continue
        seeds.append(float(center))

    best_t = float(seeds[0])
    best_score = -1.0
    cand_scores: dict[float, float] = {}
    for t in sorted(set(round(c, 3) for c in seeds)):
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
        score = float(np.sum(onset_env[idx])) / float(len(beat_frames))
        cand_scores[float(t)] = float(score)
        if score > best_score:
            best_score = score
            best_t = float(t)

    if best_score < 0.0:
        return float(np.clip(float(bases[0]), bpm_min, bpm_max))

    # 하프타임 오인 보정:
    # 저속 템포가 선택됐더라도 2배 후보 점수가 충분히 근접하면 2배를 채택한다.
    # (업템포 8비트 곡에서 절반 BPM으로 고르는 현상 완화)
    if best_t < prefer_double_below:
        dbl_target = float(best_t * 2.0)
        if bpm_min <= dbl_target <= bpm_max and cand_scores:
            near = min(cand_scores.keys(), key=lambda k: abs(float(k) - dbl_target))
            if abs(float(near) - dbl_target) <= 0.6:
                if cand_scores[near] >= (best_score * double_score_ratio):
                    return float(near)

    # 삼중 모드(저속/중간/고속)에서 중간 템포가 의미 있게 존재하면 채택:
    # 예) 80/160 둘 다 강하지만 120~135 피크도 큰 경우.
    if len(peaks) >= 3:
        low = max((p for p in peaks if 60.0 <= p[0] <= 95.0), key=lambda x: x[1], default=None)
        high = max((p for p in peaks if 145.0 <= p[0] <= 185.0), key=lambda x: x[1], default=None)
        mid = max((p for p in peaks if 108.0 <= p[0] <= 138.0), key=lambda x: x[1], default=None)
        if low and high and mid:
            low_c = float(low[1])
            high_c = float(high[1])
            mid_c = float(mid[1])
            # 중간 피크가 충분히 의미 있고(저/고 중 작은 쪽의 40% 이상),
            # 현재 최적이 저속(혹은 그 2배)이라면 중간값으로 전환.
            if mid_c >= (min(low_c, high_c) * 0.40):
                if (60.0 <= best_t <= 95.0) or (145.0 <= best_t <= 185.0):
                    return float(mid[0])
    return best_t


def estimate_bpm(wav_path: Path, *, sr: int = 22050, hop_length: int = 512) -> float:
    y, sr = librosa.load(str(wav_path), sr=sr, mono=True)
    return estimate_bpm_from_array(y, sr, hop_length=hop_length)
