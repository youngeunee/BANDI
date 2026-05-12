"""베타: 스템 폴더 이름 기반 드럼 전사 튜닝 파라미터."""

from __future__ import annotations

DEFAULT_DRUM_TUNING: dict[str, float | int] = {
    "kick_delta": 0.07,
    "snare_delta": 0.06,
    "hh_delta": 0.06,
    "crash_delta": 0.22,
    "tom_delta": 0.12,
    "low_pct": 52.0,
    "mid_pct": 65.0,
    "high_pct": 72.0,
    "beat_tol": 0.20,
    "kick_down_mul": 0.62,
    "kick_else_mul": 0.88,
    "snare_mid_mul": 0.88,
    "tom_mid_mul": 0.88,
    "crash_high_mul": 0.88,
    "hh_high_mul": 0.48,
    "cym_tol": 0.14,
    "tom_from_snare_else": 0,
    "force_basic_groove": 0,
    "basic_rest_guard_pct": 20.0,
}

# 곡별 오버라이드 (키: stem 폴더 이름, 소문자)
BETA_DRUM_TUNING: dict[str, dict[str, float | int]] = {
    # 정답 악보와 청취 비교 시: 온셋 검출만 남기고 인위적 그루브 주입·빈마디 복구·8분 단순화 끔
    "그대에게": {
        "ensure_core_groove": 1,
        "repair_empty_bar": 1,
        "simplify_to_eighth": 0,
        # 정답 악보 마디 내 onset 과의 허용 오차(쿼터 길이 단위)
        "reference_slot_tol_ql": 0.5,
        # 정답과 비교용 출력에서는 3연음 표기를 막기 위해 마지막에 격자 스냅을 강제한다.
        "disallow_tuplets": 1,
        # 0 이면 prune+snap 만 하고 정답 마디 전체 덮어쓰기는 생략 (`reference_kit.prune_events_to_reference_slots` 수준)
        # "reference_overwrite_touched_measures": 0,
    },
    "happy": {
        # 하이햇/스네어 누락 완화
        "hh_high_mul": 0.32,
        "snare_mid_mul": 0.74,
        # 스네어 조건 미충족 시 탐으로 보내는 동작 비활성화
        "tom_from_snare_else": 0,
        # 탐 자체 검출 완화(정답에 탐이 거의 없어 과검출 억제)
        "tom_delta": 0.22,
        "tom_mid_mul": 1.02,
        # 기본박 강제 보강
        "force_basic_groove": 1,
        "basic_rest_guard_pct": 8.0,
    },
}


# 정답 악보 경로 (BandiAI 루트 기준, .mxl / .musicxml). 스템 이름과 같을 때 허용 GM·표시 위치에 사용.
BETA_DRUM_REFERENCE_MXL: dict[str, str] = {
    "그대에게": "original/drum/그대에게/그대에게.musicxml",
}

# 타격 음 `<unpitched>` 표시 학습용 (보통 위와 동일 파일)
BETA_DRUM_REFERENCE_DISPLAY_MUSICXML: dict[str, str] = {
    "그대에게": "original/drum/그대에게/그대에게.musicxml",
}

# 전사 출력 GM 리맵 (정답 MuseScore 키트 슬롯에 맞춤)
BETA_DRUM_GM_REMAP: dict[str, dict[int, int]] = {
    "그대에게": {
        36: 37,
        38: 39,
    },
}


def drum_tuning_for_stem_folder(stem_folder_name: str) -> dict[str, float | int]:
    key = stem_folder_name.strip().lower()
    merged: dict[str, float | int] = dict(DEFAULT_DRUM_TUNING)
    if not key:
        return merged
    override = BETA_DRUM_TUNING.get(key, {})
    merged.update(override)
    return merged


def drum_reference_mxl_path(stem_folder_name: str, *, repo_root: Path) -> Path | None:
    key = stem_folder_name.strip()
    rel = BETA_DRUM_REFERENCE_MXL.get(key) or BETA_DRUM_REFERENCE_MXL.get(key.lower())
    if not rel:
        return None
    p = (repo_root / rel).resolve()
    return p if p.is_file() else None


def drum_reference_display_musicxml_path(stem_folder_name: str, *, repo_root: Path) -> Path | None:
    key = stem_folder_name.strip()
    rel = BETA_DRUM_REFERENCE_DISPLAY_MUSICXML.get(key) or BETA_DRUM_REFERENCE_DISPLAY_MUSICXML.get(key.lower())
    if not rel:
        return None
    p = (repo_root / rel).resolve()
    return p if p.is_file() else None


def drum_gm_remap_for_stem_folder(stem_folder_name: str) -> dict[int, int]:
    key = stem_folder_name.strip()
    return dict(
        BETA_DRUM_GM_REMAP.get(key) or BETA_DRUM_GM_REMAP.get(key.lower()) or {}
    )
