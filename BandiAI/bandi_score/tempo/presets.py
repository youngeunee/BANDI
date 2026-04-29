"""베타: Demucs 스템 폴더 이름(곡 스템 디렉터리명) → 악보용 BPM."""

from __future__ import annotations

# 키는 소문자로 조회합니다. (예: .../htdemucs/happy → "happy")
BETA_STEM_BPM: dict[str, float] = {
    "happy": 160.0,
}


def beta_bpm_for_stem_folder(stem_folder_name: str) -> float | None:
    key = stem_folder_name.strip().lower()
    if not key:
        return None
    v = BETA_STEM_BPM.get(key)
    return float(v) if v is not None else None
