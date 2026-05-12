"""드럼 BPM 해석: 프리셋 없이 ``drums.wav`` 기준 자동 추정만 사용."""

from __future__ import annotations

from pathlib import Path


def resolve_drums_bpm(drums_wav: Path, *, bpm_preprocess: str = "percussive_norm") -> float:
    """``drums.wav`` 에서 ``estimate_bpm`` 으로만 BPM을 정한다.

    고정 BPM이 필요하면 ``run_score_pipeline(..., tempo_bpm=...)`` / ``--score-bpm`` 을 사용한다.
    """
    from bandi_score.tempo.estimator import estimate_bpm

    return estimate_bpm(drums_wav, preprocess=bpm_preprocess)
