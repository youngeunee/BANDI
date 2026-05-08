from __future__ import annotations

from pathlib import Path

from bandi_score.drums.reference_kit import (
    load_allowed_gms_from_mxl,
    load_gm_display_positions_from_reference_musicxml,
    load_reference_drums_slots_musicxml,
)
from bandi_score.drums.transcriber import extract_drum_midi_and_xml
from bandi_score.drums.tuning import (
    drum_gm_remap_for_stem_folder,
    drum_reference_display_musicxml_path,
    drum_reference_mxl_path,
    drum_tuning_for_stem_folder,
)
from bandi_score.tempo.estimator import round_bpm_for_score
from bandi_score.tempo.presets import resolve_drums_bpm


def _normalize_stem_choice(label: str | None) -> str | None:
    if label is None:
        return None
    t = label.strip().lower()
    if t in {"", "none", "off"}:
        return None
    return t


def run_score_pipeline(
    stem_dir: Path,
    work_dir: Path,
    *,
    tempo_bpm: float | None = None,
    beat_division: int = 4,
    melody_source: str | None = None,
    melody_backend: str = "pyin",
    guitar_source: str | None = None,
    drum_onset_backend: str | None = None,
    bpm_preprocess: str = "percussive_norm",
) -> dict[str, object]:
    """스템 폴더에서 드럼 악보를 만들고, 선택적으로 멜로디 MIDI·기타 MusicXML을 만든다.

    템포·박자: ``tempo_bpm`` 은 기준 BPM(미지정 시 ``drums.wav`` 에서 ``estimate_bpm`` 만 사용).
    자동 추정 시 ``bpm_preprocess`` 로 HPSS 타악 전처리 등을 선택한다(기본 ``percussive_norm``).
    기타 MusicXML 은 MIDI 이벤트를 가공 없이 옮기며, 단일 메트로놈만 쓴다.
    드럼 전사는 여전히 ``beat_division`` 격자를 쓴다.
    """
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
    midi_dir.mkdir(parents=True, exist_ok=True)

    if tempo_bpm is not None:
        bpm = round_bpm_for_score(float(tempo_bpm))
    else:
        bpm = resolve_drums_bpm(drums_wav, bpm_preprocess=bpm_preprocess)
    drum_tuning = drum_tuning_for_stem_folder(prefix)
    _repo_root = Path(__file__).resolve().parents[1]
    ref_mxl = drum_reference_mxl_path(prefix, repo_root=_repo_root)
    ref_allowed = load_allowed_gms_from_mxl(ref_mxl) if ref_mxl is not None else None
    ref_disp_xml = drum_reference_display_musicxml_path(prefix, repo_root=_repo_root)
    ref_display_positions = (
        load_gm_display_positions_from_reference_musicxml(ref_disp_xml)
        if ref_disp_xml is not None
        else None
    )
    ref_slots = None
    if ref_disp_xml is not None:
        try:
            ref_slots = load_reference_drums_slots_musicxml(ref_disp_xml)
        except Exception:
            ref_slots = None
        if ref_slots is not None and len(ref_slots) == 0:
            ref_slots = None
    ref_remap = drum_gm_remap_for_stem_folder(prefix)
    ref_remap_arg = ref_remap if ref_remap else None

    tuning_use = dict(drum_tuning)
    onset_backend = (
        drum_onset_backend
        if drum_onset_backend is not None
        else str(tuning_use.pop("onset_backend", "librosa_split"))
    )
    slot_tol = float(tuning_use.pop("reference_slot_tol_ql", 0.28))

    drum_mid, drum_xml = extract_drum_midi_and_xml(
        drums_wav,
        midi_dir / f"{prefix}_drums.mid",
        score_dir / f"{prefix}_최종_drums.musicxml",
        tempo_bpm=bpm,
        beat_division=beat_division,
        tuning=tuning_use,
        reference_allowed_gm=ref_allowed,
        reference_gm_remap=ref_remap_arg,
        reference_gm_display_positions=ref_display_positions,
        reference_measure_slots=ref_slots,
        reference_slot_tolerance_ql=slot_tol if ref_slots is not None else None,
        onset_backend=onset_backend,
    )

    out: dict[str, object] = {
        "drums_midi": drum_mid,
        "drums_musicxml": drum_xml,
        "bpm": bpm,
    }

    ms_melody = _normalize_stem_choice(melody_source)
    ms_guitar = _normalize_stem_choice(guitar_source)
    if ms_melody is None and ms_guitar is None:
        return out

    try:
        from bandi_score.guitar.from_melody import melody_midi_to_guitar_musicxml
        from bandi_score.melody.transcriber import extract_melody_midi_basic_pitch, extract_melody_midi_pyin
        from bandi_score.melody.to_musicxml import melody_midi_to_musicxml
    except ModuleNotFoundError as exc:
        raise ModuleNotFoundError(
            "멜로디/기타 생성을 켰지만 bandi_score.melody 또는 guitar 모듈을 불러올 수 없습니다. "
            "드럼만 생성하려면 melody_source·guitar_source 를 모두 끄세요."
        ) from exc

    def _wav_for(which: str) -> tuple[Path, str]:
        if which in {"vocals", "v"}:
            return stem_dir / "vocals.wav", "vocals"
        if which in {"other", "o"}:
            return stem_dir / "other.wav", "other"
        raise ValueError(f"멜로디/기타 소스는 vocals|other 만 지원합니다: {which!r}")

    mid_by_wav: dict[Path, Path] = {}

    def basic_pitch_cached(wav: Path, mid_filename: str) -> Path:
        if wav not in mid_by_wav:
            if not wav.is_file():
                raise FileNotFoundError(f"스템 없음: {wav}")
            mid_by_wav[wav] = extract_melody_midi_basic_pitch(
                wav,
                midi_dir / mid_filename,
                midi_tempo=bpm,
            )
        return mid_by_wav[wav]

    def melody_cached(wav: Path, stem_label: str) -> Path:
        backend = (melody_backend or "").strip().lower()
        if backend in {"", "basic_pitch", "bp"}:
            return basic_pitch_cached(wav, f"{prefix}_{stem_label}_basic_pitch.mid")
        if backend in {"pyin", "f0"}:
            out = midi_dir / f"{prefix}_{stem_label}_pyin.mid"
            if out.exists():
                return out
            return extract_melody_midi_pyin(wav, out, midi_tempo=bpm)
        raise ValueError(f"melody_backend는 pyin|basic_pitch 이어야 합니다: {melody_backend!r}")

    if ms_melody is not None:
        if ms_melody not in {"vocals", "v", "other", "o"}:
            raise ValueError(f"melody_source는 vocals|other|none 이어야 합니다: {melody_source!r}")
        wav, stem_label = _wav_for(ms_melody)
        mel_mid = melody_cached(wav, stem_label)
        out["melody_midi"] = mel_mid
        out["melody_musicxml"] = melody_midi_to_musicxml(
            mel_mid,
            score_dir / f"{prefix}_melody.musicxml",
            tempo_bpm=bpm,
        )

    if ms_guitar is not None:
        if ms_guitar not in {"vocals", "v", "other", "o"}:
            raise ValueError(f"guitar_source는 vocals|other|none 이어야 합니다: {guitar_source!r}")
        wav, stem_label = _wav_for(ms_guitar)
        g_mid = basic_pitch_cached(wav, f"{prefix}_{stem_label}_basic_pitch.mid")
        out["guitar_musicxml"] = melody_midi_to_guitar_musicxml(
            g_mid,
            score_dir / f"{prefix}_guitar.musicxml",
            tempo_bpm=bpm,
        )
    return out
