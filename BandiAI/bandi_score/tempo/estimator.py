from __future__ import annotations

from pathlib import Path

import librosa
import numpy as np


def round_bpm_for_score(bpm: float) -> float:
    """MusicXML/MIDI 용 BPM을 정수로 반올림."""
    return float(round(float(bpm)))


def preprocess_audio_for_bpm(y: np.ndarray, sr: int, mode: str) -> np.ndarray:
    """BPM 추정 전 오디오 전처리.

    - ``none``: 원 신호
    - ``percussive``: librosa HPSS 타악만 (리듬 온셋 강조)
    - ``percussive_norm``: 타악만 + 피크 정규화

    드럼 전사에는 쓰지 않고 템포 추정 경로에만 쓴다.
    """
    m = (mode or "none").strip().lower()
    if m in {"", "none", "off", "raw"}:
        return np.asarray(y, dtype=np.float32)

    y1 = np.asarray(y, dtype=np.float32).reshape(-1)
    if m in {"percussive", "perc", "p"}:
        _h, y_p = librosa.effects.hpss(y1)
        return np.asarray(y_p, dtype=np.float32)

    if m in {"percussive_norm", "percussive-normal", "pn", "perc_norm"}:
        _h, y_p = librosa.effects.hpss(y1)
        y_p = np.asarray(y_p, dtype=float)
        peak = float(np.max(np.abs(y_p)))
        if peak > 1e-10:
            y_p = (y_p / peak * 0.99).astype(np.float32)
        else:
            y_p = y_p.astype(np.float32)
        return y_p

    raise ValueError(
        "bpm_preprocess 는 none|percussive|percussive_norm 중 하나여야 합니다: " + repr(mode)
    )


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


def _mean_onset_score_at_bpm(
    onset_env: np.ndarray,
    sr: int,
    *,
    hop_length: int,
    bpm: float,
    min_beats: int = 4,
) -> float:
    """주어진 BPM으로 beat_track 고정 시 박 스텝에서의 onset strength 평균 (-1 이면 실패)."""
    _tempo, beat_frames = librosa.beat.beat_track(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
        start_bpm=float(bpm),
        tightness=200,
    )
    if beat_frames is None or len(beat_frames) < min_beats:
        return -1.0
    idx = np.clip(beat_frames.astype(int), 0, len(onset_env) - 1)
    return float(np.sum(onset_env[idx])) / float(len(beat_frames))


def estimate_bpm_from_array(
    y: np.ndarray,
    sr: int,
    *,
    hop_length: int = 512,
    bpm_min: float = 48.0,
    bpm_max: float = 220.0,
    prefer_double_below: float = 100.0,
    double_score_ratio: float = 0.76,
    half_time_direct_double: bool = True,
    half_time_double_min_ratio: float = 0.68,
    prefer_primary_on_double_tie: bool = True,
    prefer_primary_min_bpm: float = 88.0,
    prefer_primary_max_bpm: float = 118.0,
    double_tie_score_ratio: float = 0.999,
    preprocess: str = "percussive_norm",
) -> float:
    """
    beat_track 단일 값은 절반/두 배 템포(옥타브)와 자주 혼동됩니다.
    librosa가 준 템포 후보(복수일 수 있음)마다 base / 2*base / base/2 를 넓혀 두고,
    박 프레임에서의 onset_strength **평균**(박당 강도)이 가장 큰 BPM을 고릅니다.
    (합만 쓰면 박이 두 배로 잡힐수록 점수만 커져 2배 템포로 치우칩니다.)

    ``half_time_direct_double``: 후보에 2배가 없을 수 있어, 저구간(약 62~100 BPM)이면
    ``2*best``를 직접 재점수해 ``half_time_double_min_ratio`` 이상이면 상향한다.

    ``prefer_primary_on_double_tie``: ``beat_track`` 이 준 1차 템포(``bases[0]``)가 약 88~118 BPM 이고,
    최고 점수 BPM이 그 **약 2배**인데 점수가 **거의 동점**이면 1차(쿼터 박)를 택한다.
    하이햇 16비트가 많은 드럼에서 2배 템포만 이기는 편향을 줄인다. (happy 등 1차<88 이면 적용 안 함)

    ``preprocess``: ``percussive_norm``(기본)은 HPSS 타악 + 피크 정규화 후 추정. 원 신호는 ``none``.
    """
    y = preprocess_audio_for_bpm(y, sr, preprocess)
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
        score = _mean_onset_score_at_bpm(
            onset_env, sr, hop_length=hop_length, bpm=float(t)
        )
        if score < 0.0:
            continue
        cand_scores[float(t)] = float(score)
        if score > best_score:
            best_score = score
            best_t = float(t)

    if best_score < 0.0:
        return round_bpm_for_score(float(np.clip(float(bases[0]), bpm_min, bpm_max)))

    # 하프타임 오인 보정:
    # 저속 템포가 선택됐더라도 2배 후보 점수가 충분히 근접하면 2배를 채택한다.
    # (업템포 8비트 곡에서 절반 BPM으로 고르는 현상 완화)
    if best_t < prefer_double_below:
        dbl_target = float(best_t * 2.0)
        if bpm_min <= dbl_target <= bpm_max and cand_scores:
            near = min(cand_scores.keys(), key=lambda k: abs(float(k) - dbl_target))
            if abs(float(near) - dbl_target) <= 0.6:
                if cand_scores[near] >= (best_score * double_score_ratio):
                    return round_bpm_for_score(float(near))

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
                    return round_bpm_for_score(float(mid[0]))

    # 프리셋 없이 하프타임(½ BPM)만 완화: 후보 seed에 2배가 없어도 ``best_t*2``를 직접 점수해서
    # “실제 160인데 80만 이김”일 때 160으로 올릴 여지를 준다. (진짜 느린 곡의 오판 가능성은 있음)
    if half_time_direct_double and 62.0 <= best_t <= 100.0:
        dbl = float(best_t * 2.0)
        if (
            bpm_min <= dbl <= bpm_max
            and 118.0 <= dbl <= 195.0
        ):
            s2 = _mean_onset_score_at_bpm(
                onset_env, sr, hop_length=hop_length, bpm=dbl
            )
            if s2 >= 0.0 and s2 >= (best_score * float(half_time_double_min_ratio)):
                return round_bpm_for_score(dbl)

    # 더블타임 역방향: 2×(쿼터 박) 후보가 점수만으로 이겼지만 librosa 1차와 거의 동점이면 1차 채택.
    # (예: 항복류 ~96 vs ~191 동점 — 191 대신 96. happy 는 보통 1차<88 이라 여기 안 탐)
    if prefer_primary_on_double_tie:
        primary = float(bases[0])
        if (
            prefer_primary_min_bpm <= primary <= prefer_primary_max_bpm
            and best_t >= primary * 1.62
            and best_t <= primary * 2.15
        ):
            rp = round(primary, 3)
            s_pri = cand_scores.get(rp)
            if s_pri is None:
                s_pri = _mean_onset_score_at_bpm(
                    onset_env, sr, hop_length=hop_length, bpm=primary
                )
            if s_pri >= 0.0 and s_pri >= (best_score * float(double_tie_score_ratio)):
                return round_bpm_for_score(primary)

    return round_bpm_for_score(best_t)


def estimate_bpm(
    wav_path: Path,
    *,
    sr: int = 22050,
    hop_length: int = 512,
    use_windowed_median: bool = True,
    window_sec: float = 24.0,
    hop_sec: float = 12.0,
    min_duration_for_windowed: float = 45.0,
    preprocess: str = "percussive_norm",
    prefer_primary_full_track_reconcile: bool = True,
    reconcile_primary_min_bpm: float = 88.0,
    reconcile_primary_max_bpm: float = 118.0,
    reconcile_score_ratio: float = 0.999,
) -> float:
    """wav 전체 BPM 추정.

    ``use_windowed_median=True``(기본)이면 긴 오디오는 겹치는 구간별로 각각 추정한 뒤 **중앙값**으로 합친다.
    인트로/브레이크 한 구간만 맞춰 생기는 ½·2배 BPM 착각이 줄어드는 경우가 많다.

    매우 짧은 파일은 구간 나누기보다 통째 한 번 추정한다.

    긴 파일에서 창별 중앙값이 librosa 전체 트랙 1차(``beat_track``)의 약 2배이고,
    전체 온셋 점수가 1차와 거의 동점이면 **1차(쿼터 박)** 로 되돌린다
    (``prefer_primary_full_track_reconcile``). 창마다 2배 템포만 이기는 경우에 완화.

    ``preprocess``: ``estimate_bpm_from_array``와 동일(기본 ``percussive_norm``).
    전체 파형을 한 번만 전처리한 뒤 구간을 자르므로, 구간별 호출에서는 중복 HPSS를 하지 않는다.
    """
    y_loaded, sr_used = librosa.load(str(wav_path), sr=sr, mono=True)
    y_loaded = preprocess_audio_for_bpm(y_loaded, sr_used, preprocess)
    dur = float(len(y_loaded)) / float(sr_used)

    if (
        not use_windowed_median
        or dur < float(min_duration_for_windowed)
        or window_sec <= 0.0
        or hop_sec <= 0.0
        or dur < window_sec + 1e-6
    ):
        return estimate_bpm_from_array(
            y_loaded, sr_used, hop_length=hop_length, preprocess="none"
        )

    win_samples = max(1, int(round(window_sec * sr_used)))
    hop_samples = max(1, int(round(hop_sec * sr_used)))

    votes: list[float] = []
    start = 0
    while start + win_samples <= len(y_loaded):
        seg = y_loaded[start : start + win_samples]
        votes.append(
            estimate_bpm_from_array(seg, sr_used, hop_length=hop_length, preprocess="none")
        )
        start += hop_samples

    if len(votes) < 2:
        return estimate_bpm_from_array(
            y_loaded, sr_used, hop_length=hop_length, preprocess="none"
        )

    med = float(np.median(np.asarray(votes, dtype=float)))
    if prefer_primary_full_track_reconcile:
        onset_full = librosa.onset.onset_strength(
            y=y_loaded, sr=sr_used, hop_length=hop_length
        )
        tempo_arr_f, _ = librosa.beat.beat_track(
            onset_envelope=onset_full, sr=sr_used, hop_length=hop_length
        )
        bases_f = np.atleast_1d(np.asarray(tempo_arr_f, dtype=float).reshape(-1))
        if bases_f.size:
            primary_f = float(bases_f[0])
            if (
                reconcile_primary_min_bpm <= primary_f <= reconcile_primary_max_bpm
                and med >= primary_f * 1.58
                and med <= primary_f * 2.25
            ):
                s_pri = _mean_onset_score_at_bpm(
                    onset_full, sr_used, hop_length=hop_length, bpm=primary_f
                )
                s_med = _mean_onset_score_at_bpm(
                    onset_full, sr_used, hop_length=hop_length, bpm=med
                )
                if (
                    s_pri >= 0.0
                    and s_med >= 0.0
                    and s_pri >= (s_med * float(reconcile_score_ratio))
                ):
                    return round_bpm_for_score(primary_f)

    return round_bpm_for_score(med)
