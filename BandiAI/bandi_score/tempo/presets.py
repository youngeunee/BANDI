"""선택 BPM 오버라이드(비어 있으면 전부 자동 추정 + CLI --score-bpm 권장)."""

from __future__ import annotations

from pathlib import Path

# 스템 폴더명(소문자) → BPM. 비어 있으면 자동 추정; 미등록 곡은
# separate_stems.py 의 --score-bpm 으로 지정하는 편이 안전합니다.
BETA_STEM_BPM: dict[str, float] = {
    # PoC 곡: 기존 score MusicXML 메트로놈과 맞춤
    "그대에게": 129.0,
    "happy": 160.0,
    "해피": 160.0,
    "항복": 96.0,
}


def beta_bpm_for_stem_folder(stem_folder_name: str) -> float | None:
    key = stem_folder_name.strip().lower()
    if not key:
        return None
    v = BETA_STEM_BPM.get(key)
    return float(v) if v is not None else None


def resolve_drums_bpm(drums_wav: Path) -> float:
    """drums.wav 부모 폴더명으로 BETA_STEM_BPM 조회 후, 없으면 estimate_bpm."""
    from bandi_score.tempo.estimator import estimate_bpm

    name = drums_wav.resolve().parent.name
    mapped = beta_bpm_for_stem_folder(name)
    return float(mapped) if mapped is not None else float(estimate_bpm(drums_wav))
