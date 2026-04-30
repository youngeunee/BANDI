"""선택 BPM 오버라이드(비어 있으면 전부 자동 추정 + CLI --score-bpm 권장)."""

from __future__ import annotations

# 곡/폴더명 하드코딩은 넣지 않습니다. 필요 시 여기만 로컬에서 채우거나,
# separate_stems.py 의 --score-bpm 으로 지정하세요.
BETA_STEM_BPM: dict[str, float] = {}


def beta_bpm_for_stem_folder(stem_folder_name: str) -> float | None:
    key = stem_folder_name.strip().lower()
    if not key:
        return None
    v = BETA_STEM_BPM.get(key)
    return float(v) if v is not None else None
