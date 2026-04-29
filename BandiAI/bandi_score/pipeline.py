from __future__ import annotations

from pathlib import Path

from bandi_score.drums.transcriber import extract_drum_midi_and_xml
from bandi_score.drums.tuning import drum_tuning_for_stem_folder
from bandi_score.melody.transcriber import extract_melody_midi_basic_pitch
from bandi_score.tempo.estimator import estimate_bpm
from bandi_score.tempo.presets import beta_bpm_for_stem_folder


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
        mapped = beta_bpm_for_stem_folder(prefix)
        bpm = float(mapped) if mapped is not None else estimate_bpm(drums_wav)
    drum_tuning = drum_tuning_for_stem_folder(prefix)
    drum_mid, drum_xml = extract_drum_midi_and_xml(
        drums_wav,
        midi_dir / f"{prefix}_drums.mid",
        score_dir / f"{prefix}_drums.musicxml",
        tempo_bpm=bpm,
        beat_division=beat_division,
        tuning=drum_tuning,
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
