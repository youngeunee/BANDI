from __future__ import annotations

from pathlib import Path

from bandi_score.drums.reference_kit import load_allowed_gms_from_mxl
from bandi_score.drums.transcriber import extract_drum_midi_and_xml
from bandi_score.drums.tuning import (
    drum_gm_remap_for_stem_folder,
    drum_reference_mxl_path,
    drum_tuning_for_stem_folder,
)
from bandi_score.melody.transcriber import extract_melody_midi_basic_pitch
from bandi_score.tempo.presets import resolve_drums_bpm


def run_score_pipeline(
    stem_dir: Path,
    work_dir: Path,
    *,
    tempo_bpm: float | None = None,
    beat_division: int = 4,
    melody_source: str | None = "vocals",
) -> dict[str, object]:
    stem_dir = stem_dir.resolve()
    work_dir = work_dir.resolve()
    if not stem_dir.is_dir():
        raise FileNotFoundError(f"stem 폴더가 없습니다: {stem_dir}")

    drums_wav = stem_dir / "drums.wav"
    if not drums_wav.is_file():
        raise FileNotFoundError(f"drums.wav 없음: {drums_wav}")

    prefix = stem_dir.name
    midi_dir = work_dir / "midi"
    score_dir = work_dir / "score"

    if tempo_bpm is not None:
        bpm = float(tempo_bpm)
    else:
        bpm = resolve_drums_bpm(drums_wav)
    drum_tuning = drum_tuning_for_stem_folder(prefix)
    _repo_root = Path(__file__).resolve().parents[1]
    ref_mxl = drum_reference_mxl_path(prefix, repo_root=_repo_root)
    ref_allowed = load_allowed_gms_from_mxl(ref_mxl) if ref_mxl is not None else None
    ref_remap = drum_gm_remap_for_stem_folder(prefix)
    ref_remap_arg = ref_remap if ref_remap else None

    drum_mid, drum_xml = extract_drum_midi_and_xml(
        drums_wav,
        None,
        score_dir / f"{prefix}_최종_drums.musicxml",
        tempo_bpm=bpm,
        beat_division=beat_division,
        tuning=drum_tuning,
        reference_allowed_gm=ref_allowed,
        reference_gm_remap=ref_remap_arg,
    )

    out: dict[str, object] = {
        "drums_midi": drum_mid,
        "drums_musicxml": drum_xml,
        "bpm": bpm,
    }

    ms = (melody_source or "").strip().lower()
    if ms in {"", "none", "off"}:
        return out

    if ms in {"vocals", "v"}:
        src = stem_dir / "vocals.wav"
        label = "vocals"
    elif ms in {"other", "o"}:
        src = stem_dir / "other.wav"
        label = "other"
    else:
        raise ValueError(f"melody_source는 vocals|other|none 이어야 합니다: {melody_source!r}")

    if not src.is_file():
        raise FileNotFoundError(f"{label}.wav 없음: {src}")

    mel_mid = extract_melody_midi_basic_pitch(src, midi_dir / f"{prefix}_{label}_basic_pitch.mid")
    out["melody_midi"] = mel_mid
    return out
