from __future__ import annotations

import json
import re
import shutil
import subprocess
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from typing import Any
import xml.etree.ElementTree as ET

from bandi_api import config


def _sanitize_title(title: str) -> str:
    slug = re.sub(r"[^\w\-]", "_", title.strip())
    slug = re.sub(r"_+", "_", slug).strip("_")
    return slug or "untitled"


def _ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def _raw_midi_dir(job_dir: Path) -> Path:
    return job_dir / "midi" / "raw"


def _quantized_midi_dir(job_dir: Path) -> Path:
    return job_dir / "midi" / "quantized"


def _source_url(job: dict[str, Any]) -> str | None:
    url = job.get("url")
    if isinstance(url, str) and url.strip():
        return url.strip()
    return None


def _download_source(job: dict[str, Any], job_dir: Path) -> Path:
    input_dir = job_dir / "input"
    _ensure_dir(input_dir)
    source_path = input_dir / "source.mp3"
    url = _source_url(job)
    if url is None:
        raise ValueError("BandiAI job requires an S3 mp3 URL in url/sourceUrl for now.")
    if url.startswith("file://"):
        local_path = Path(url.removeprefix("file://"))
        if not local_path.is_file():
            raise FileNotFoundError(local_path)
        shutil.copy2(local_path, source_path)
        return source_path
    if "://" not in url:
        local_path = Path(url)
        if not local_path.is_file():
            raise FileNotFoundError(local_path)
        shutil.copy2(local_path, source_path)
        return source_path
    urllib.request.urlretrieve(url, source_path)
    return source_path


def _separate_stems(source_mp3: Path, job_dir: Path) -> Path:
    from separate_stems import separate_with_demucs

    separated_root = job_dir / "stems"
    return separate_with_demucs(
        input_audio=source_mp3,
        output_root=separated_root,
        model_name=config.DEMUX_MODEL,
        device=config.DEMUCS_DEVICE,
    )


def _analyze_rhythm(source_audio: Path, stem_dir: Path) -> dict[str, Any]:
    from bandi_score.tempo.presets import resolve_drums_bpm

    drums_wav = stem_dir / "drums.wav"
    # drums.wav preferred: isolated drum stem gives cleaner beat phase than full mix
    beat_source = drums_wav if drums_wav.is_file() else source_audio
    bpm_source = "madmom"
    beat_times: list[float] = []
    detected_bpm: float | None = None
    beat_grid_bpm: float | None = None
    bpm_adjustment: str | None = None
    try:
        from madmom.features.tempo import TempoEstimationProcessor
        from madmom.features.beats import DBNBeatTrackingProcessor, RNNBeatProcessor

        act = RNNBeatProcessor()(str(beat_source))
        tempi = TempoEstimationProcessor(fps=100)(act)
        detected_bpm = float(tempi[0][0])
        beat_times = [float(t) for t in DBNBeatTrackingProcessor(fps=100)(act)]
        beat_grid_bpm = _bpm_from_beat_times(beat_times)
        bpm, bpm_adjustment = _choose_consistent_bpm(detected_bpm, beat_grid_bpm)
        if bpm_adjustment != "tempo_estimate":
            bpm_source = "madmom_beat_grid_drums" if beat_source == drums_wav else "madmom_beat_grid"
        else:
            bpm_source = "madmom_drums" if beat_source == drums_wav else "madmom"
    except Exception:
        if not drums_wav.is_file():
            raise FileNotFoundError(f"drums.wav not found: {drums_wav}")
        bpm = float(resolve_drums_bpm(drums_wav))
        bpm_source = "fallback_drums"
    return {
        "bpm": bpm,
        "bpmSource": bpm_source,
        "detectedTempoBpm": detected_bpm,
        "beatGridBpm": beat_grid_bpm,
        "bpmAdjustment": bpm_adjustment,
        "beatTimes": beat_times,
        "beats": config.DEFAULT_BEATS,
        "beatType": config.DEFAULT_BEAT_TYPE,
        "timeSignature": f"{config.DEFAULT_BEATS}/{config.DEFAULT_BEAT_TYPE}",
        "beatDivision": config.BEAT_DIVISION,
    }


def _bpm_from_beat_times(beat_times: list[float]) -> float | None:
    if len(beat_times) < 4:
        return None

    intervals = [
        float(b) - float(a)
        for a, b in zip(beat_times, beat_times[1:])
        if 0.2 <= float(b) - float(a) <= 2.0
    ]
    if not intervals:
        return None

    intervals.sort()
    median_interval = intervals[len(intervals) // 2]
    if median_interval <= 0:
        return None
    return 60.0 / median_interval


def _choose_consistent_bpm(detected_bpm: float, beat_grid_bpm: float | None) -> tuple[float, str]:
    if beat_grid_bpm is None or beat_grid_bpm <= 0:
        return float(detected_bpm), "tempo_estimate"

    detected = float(detected_bpm)
    beat_grid = float(beat_grid_bpm)
    if detected <= 0:
        return beat_grid, "beat_grid"

    ratio = beat_grid / detected
    # madmom can report the half-time tempo while DBNBeatTrackingProcessor emits
    # the actual beat grid. All downstream extractors must receive one shared
    # grid, so prefer beatTimes when the disagreement is an octave relation.
    if 1.75 <= ratio <= 2.25:
        return detected * 2.0, "beat_grid_octave_corrected"
    if 0.44 <= ratio <= 0.57:
        return detected / 2.0, "beat_grid_octave_corrected"

    if abs(beat_grid - detected) / detected <= 0.08:
        return beat_grid, "beat_grid_refined"

    return detected, "tempo_estimate"


def _run_drums(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    from bandi_score.pipeline import run_score_pipeline

    result = run_score_pipeline(
        stem_dir=stem_dir,
        work_dir=job_dir,
        tempo_bpm=float(analysis["bpm"]),
        beat_division=int(analysis["beatDivision"]),
        melody_source=None,
        guitar_source=None,
        first_beat_sec=0.0,  # phase_q=0 강제: _quantize_parts_to_grid에서 일괄 정렬
    )
    out = {key: Path(value) for key, value in result.items() if isinstance(value, Path)}
    if "drums_midi" in out:
        raw_midi = _raw_midi_dir(job_dir) / f"{stem_dir.name}_drums.mid"
        _move_path(out["drums_midi"], raw_midi)
        out["raw_drums_midi"] = raw_midi
        out.pop("drums_midi", None)
    return out


def _generate_fallback_drums(stem_dir: Path, job_dir: Path, analysis: dict[str, Any], source_mp3: Path) -> dict[str, Path]:
    from bandi_score.drums.transcriber import extract_drum_midi_and_xml

    drums_wav = stem_dir / "drums.wav"
    raw_midi = _raw_midi_dir(job_dir) / f"{stem_dir.name}_drums.mid"
    score_dir = job_dir / "score"
    score_dir.mkdir(parents=True, exist_ok=True)

    extract_drum_midi_and_xml(
        drums_wav,
        raw_midi,
        score_dir / f"{stem_dir.name}_최종_drums.musicxml",
        tempo_bpm=float(analysis["bpm"]),
        beat_division=int(analysis["beatDivision"]),
        first_beat_sec=0.0,
        tuning={"force_basic_groove": 1, "ensure_core_groove": 1},
    )
    return {"raw_drums_midi": raw_midi}


def _run_vocal_melody(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    vocals_wav = stem_dir / "vocals.wav"
    if not vocals_wav.is_file():
        return {}

    from bandi_score.melody.chordmini_stage import process_melody

    bpm = float(analysis["bpm"])
    midi_path = _raw_midi_dir(job_dir) / f"{stem_dir.name}_vocal_melody.mid"
    generated_midi = process_melody(
        input_audio=vocals_wav,
        work_dir=job_dir,
        with_lyrics=True,
        bpm=bpm,
        correct_octave=True,
        use_bve=config.VOCAL_MELODY_USE_BVE,
        bve_model=config.VOCAL_MELODY_BVE_MODEL,
        bve_device=config.VOCAL_MELODY_BVE_DEVICE,
    )
    _move_path(generated_midi, midi_path)
    return {"raw_vocal_melody_midi": midi_path}


def _run_guitar(stem_dir: Path, job_dir: Path, analysis: dict[str, Any], outputs: dict[str, Path]) -> dict[str, Path]:
    guitar_wav = stem_dir / "guitar.wav"
    if not guitar_wav.is_file():
        guitar_wav = stem_dir / "other.wav"
    if not guitar_wav.is_file():
        return {}

    from bandi_score.guitar.chordmini_stage import process_guitar_chordmini
    from bandi_score.melody.transcriber import extract_melody_midi_basic_pitch

    bpm = float(analysis["bpm"])

    chord_midi = _raw_midi_dir(job_dir) / f"{stem_dir.name}_guitar_chords.mid"
    chord_result, generated_chord_midi = process_guitar_chordmini(
        input_audio=guitar_wav,
        work_dir=job_dir,
        bpm=bpm,
    )
    _move_path(generated_chord_midi, chord_midi)

    chords_json = _raw_midi_dir(job_dir) / f"{stem_dir.name}_guitar_chords.json"
    chords_json.write_text(
        json.dumps(chord_result.get("chords", []), ensure_ascii=False),
        encoding="utf-8",
    )

    melody_midi = _raw_midi_dir(job_dir) / f"{stem_dir.name}_guitar_melody.mid"
    extract_melody_midi_basic_pitch(
        guitar_wav,
        melody_midi,
        midi_tempo=bpm,
    )
    return {
        "raw_guitar_chords_midi": chord_midi,
        "raw_guitar_melody_midi": melody_midi,
        "guitar_chords_json": chords_json,
    }


def _run_bass(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    bass_wav = stem_dir / "bass.wav"
    if not bass_wav.is_file():
        return {}

    from transcribe_bass_pyin import transcribe_bass_with_pyin

    midi_path = _raw_midi_dir(job_dir) / f"{stem_dir.name}_bass.mid"
    bpm = float(analysis["bpm"])
    transcribe_bass_with_pyin(
        input_wav=bass_wav,
        output_midi=midi_path,
        bpm=bpm,
        grid=16,
        min_pitch=24,
        max_pitch=64,
        min_probability=0.15,
        min_energy_ratio=0.08,
        min_duration=0.04,
        merge_gap=0.12,
        velocity=90,
        max_jump=12,
        short_jump_duration=0.20,
        frame_length=4096,
        hop_length=256,
        split_attacks=True,
        attack_delta=0.07,
        fill_rest_grids=1,
        score_start_time=0.0,
        quantize=False,
    )
    return {"raw_bass_midi": midi_path}


def _run_piano(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    input_midi = job_dir / "midi" / f"{stem_dir.name}_arrangement_input.mid"
    if not input_midi.is_file():
        return {}

    from bandi_score.arrangement.arrangement_song import generate_piano_only
    from bandi_score.arrangement.postprocess_piano_midi import postprocess_piano_midi

    raw_midi = job_dir / "midi" / f"{stem_dir.name}_piano_raw.mid"
    playable_midi = job_dir / "midi" / f"{stem_dir.name}_piano_playable.mid"

    generate_piano_only(
        input_midi=input_midi,
        output_midi=raw_midi,
        piano_model=config.ARRANGEMENT_PIANO_MODEL,
        device=config.ARRANGEMENT_DEVICE,
    )
    chord_midi = job_dir / "midi" / "quantized" / f"{stem_dir.name}_guitar_chords.mid"
    postprocess_piano_midi(
        str(raw_midi),
        str(playable_midi),
        chord_midi=str(chord_midi) if chord_midi.is_file() else None,
    )
    return {"piano_raw_midi": raw_midi, "piano_midi": playable_midi}


def _with_retry(fn, *args, max_attempts: int = 3, delay: float = 2.0, **kwargs):
    for attempt in range(max_attempts):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:
            if attempt == max_attempts - 1:
                raise
            print(f"[bandi-ai] retrying {fn.__name__} attempt={attempt + 1}/{max_attempts} error={exc}", flush=True)
            time.sleep(delay)


def _warm_torch_import() -> None:
    """Register PyTorch extension modules before worker threads import model code."""
    try:
        import torch  # noqa: F401
        import torch.distributed.rpc  # noqa: F401
    except ModuleNotFoundError:
        return


def _move_path(src: Path, dst: Path) -> Path:
    src = Path(src)
    dst = Path(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.resolve() == dst.resolve():
        return dst
    if dst.exists():
        dst.unlink()
    shutil.move(str(src), str(dst))
    return dst


def _build_arrangement_input(stem_dir: Path, job_dir: Path, analysis: dict[str, Any], outputs: dict[str, Path]) -> dict[str, Path]:
    midi_keys = [
        "vocal_melody_midi",
        "guitar_chords_midi",
        "guitar_melody_midi",
        "drums_midi",
        "bass_midi",
    ]
    midi_by_key = {key: outputs[key] for key in midi_keys if key in outputs and outputs[key].is_file()}
    if not midi_by_key:
        return {}

    out_path = job_dir / "midi" / f"{stem_dir.name}_arrangement_input.mid"
    _merge_midis(midi_by_key, out_path, analysis=analysis)
    return {"arrangement_input_midi": out_path}


def _merge_midis(midi_by_key: dict[str, Path], output_midi: Path, *, analysis: dict[str, Any]) -> Path:
    import pretty_midi

    bpm = float(analysis["bpm"])

    output_midi.parent.mkdir(parents=True, exist_ok=True)
    merged = pretty_midi.PrettyMIDI(initial_tempo=float(bpm))
    merged.time_signature_changes = [
        pretty_midi.TimeSignature(config.DEFAULT_BEATS, config.DEFAULT_BEAT_TYPE, 0.0)
    ]

    for key, midi_path in midi_by_key.items():
        pm = pretty_midi.PrettyMIDI(str(midi_path))
        for inst in pm.instruments:
            copied = deepcopy(inst)
            if not copied.name:
                copied.name = Path(midi_path).stem
            merged.instruments.append(copied)

    merged.write(str(output_midi))
    return output_midi


def _resolve_grid_offset(drum_midi: Path | None, analysis: dict[str, Any], quarter_sec: float) -> tuple[float, str]:
    beat_times = analysis.get("beatTimes", [])
    beat_division = int(analysis.get("beatDivision", config.BEAT_DIVISION))
    step = quarter_sec / float(max(1, beat_division))
    if not beat_times or step <= 0:
        return 0.0, "bpm_zero"
    # beat_times[i] % step approximates the same phase offset across all beats.
    # Median over all beats is far more robust than beat_times[0] alone.
    offsets = sorted(float(t) % step for t in beat_times)
    offset = offsets[len(offsets) // 2]
    return offset, "beat_grid_phase_median"


def _infer_drum_grid_offset(drum_midi: Path | None, quarter_sec: float) -> float | None:
    if drum_midi is None or not Path(drum_midi).is_file():
        return None

    try:
        import pretty_midi

        pm = pretty_midi.PrettyMIDI(str(drum_midi))
    except Exception:
        return None

    beat_anchor_pitches = {35, 36, 38, 40}
    starts = [
        float(note.start)
        for inst in pm.instruments
        for note in inst.notes
        if int(note.pitch) in beat_anchor_pitches
    ]
    if not starts:
        starts = [float(note.start) for inst in pm.instruments for note in inst.notes]
    if not starts:
        return None

    # Bin at 1/16-beat resolution to avoid tiny MIDI serialization jitter.
    bin_size = quarter_sec / 16.0
    bins: dict[int, int] = {}
    for start in starts:
        idx = int(round((start % quarter_sec) / bin_size)) % 16
        bins[idx] = bins.get(idx, 0) + 1
    best_idx = max(bins, key=bins.get)
    return float(best_idx * bin_size)


def _snap_instrument_notes(
    inst: Any,
    *,
    part_key: str,
    quarter_sec: float,
    beat_division: int,
    grid_offset: float,
) -> None:
    if not inst.notes:
        return

    if part_key == "guitar_chords_midi":
        step = quarter_sec
    else:
        step = quarter_sec / float(max(1, beat_division))

    min_duration = max(step, 0.03)
    for note in inst.notes:
        start = _snap_time(float(note.start), step=step, offset=grid_offset)
        end = _snap_time(float(note.end), step=step, offset=grid_offset)
        if end <= start:
            end = start + min_duration
        note.start = max(0.0, start)
        note.end = max(note.start + 0.03, end)


def _snap_time(value: float, *, step: float, offset: float) -> float:
    if step <= 0:
        return value
    return round((value - offset) / step) * step


def _quantize_parts_to_grid(stem_dir: Path, job_dir: Path, analysis: dict[str, Any], outputs: dict[str, Path]) -> dict[str, Path]:
    import pretty_midi

    bpm = float(analysis["bpm"])
    quarter_sec = 60.0 / bpm
    grid_offset, grid_source = _resolve_grid_offset(outputs.get("raw_drums_midi"), analysis, quarter_sec)
    analysis["gridSource"] = grid_source
    analysis["gridOffsetSeconds"] = grid_offset

    mapping = {
        "raw_drums_midi": "drums_midi",
        "raw_vocal_melody_midi": "vocal_melody_midi",
        "raw_guitar_chords_midi": "guitar_chords_midi",
        "raw_guitar_melody_midi": "guitar_melody_midi",
        "raw_bass_midi": "bass_midi",
    }
    quantized: dict[str, Path] = {}
    for raw_key, out_key in mapping.items():
        raw_path = outputs.get(raw_key)
        if raw_path is None or not raw_path.is_file():
            continue
        out_path = _quantized_midi_dir(job_dir) / f"{stem_dir.name}_{out_key.removesuffix('_midi')}.mid"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        pm_in = pretty_midi.PrettyMIDI(str(raw_path))
        # Always write with analysis BPM so music21's tick→beat conversion matches
        # the quantization grid, regardless of what the raw MIDI stored.
        pm_out = pretty_midi.PrettyMIDI(
            initial_tempo=float(bpm),
            resolution=pm_in.resolution,
        )
        pm_out.time_signature_changes = [
            pretty_midi.TimeSignature(
                numerator=int(analysis.get("beats", config.DEFAULT_BEATS)),
                denominator=int(analysis.get("beatType", config.DEFAULT_BEAT_TYPE)),
                time=0.0,
            )
        ]
        for inst in pm_in.instruments:
            _snap_instrument_notes(
                inst,
                part_key=out_key,
                quarter_sec=quarter_sec,
                beat_division=int(analysis.get("beatDivision", config.BEAT_DIVISION)),
                grid_offset=grid_offset,
            )
            if out_key == "drums_midi":
                inst.is_drum = True
                inst.name = inst.name or "Percussion"
                _postprocess_quantized_drum_instrument(inst, min_duration=quarter_sec / 4.0)
            pm_out.instruments.append(inst)
        pm_out.write(str(out_path))
        if out_key == "bass_midi":
            from transcribe_bass_pyin import postprocess_quantized_bass_midi

            postprocess_quantized_bass_midi(
                input_midi=out_path,
                output_midi=out_path,
                bpm=bpm,
                grid=16,
                fill_rest_grids=1,
            )
        quantized[out_key] = out_path
    return quantized


def _postprocess_quantized_drum_instrument(inst: Any, *, min_duration: float) -> None:
    if not inst.notes:
        return

    grouped: dict[tuple[float, int], Any] = {}
    for note in sorted(inst.notes, key=lambda n: (float(n.start), int(n.pitch), -int(n.velocity))):
        key = (round(float(note.start), 6), int(note.pitch))
        prev = grouped.get(key)
        if prev is None or int(note.velocity) > int(prev.velocity):
            note.end = max(float(note.start) + min_duration, float(note.end))
            grouped[key] = note

    max_voices_per_slot = 3
    by_start: dict[float, list[Any]] = {}
    for note in grouped.values():
        by_start.setdefault(round(float(note.start), 6), []).append(note)

    cleaned = []
    for start, notes in by_start.items():
        notes.sort(key=lambda n: _drum_pitch_priority(int(n.pitch)))
        for note in notes[:max_voices_per_slot]:
            note.start = max(0.0, float(note.start))
            note.end = max(float(note.start) + min_duration, float(note.end))
            cleaned.append(note)
    inst.notes = sorted(cleaned, key=lambda n: (float(n.start), int(n.pitch)))


def _drum_pitch_priority(pitch: int) -> int:
    priority = {
        36: 0,  # kick
        38: 1,  # snare
        42: 2,  # closed hh
        46: 3,  # open hh
        49: 4,  # crash
        51: 5,  # ride
        43: 6,
        47: 7,
        50: 8,
    }
    return priority.get(int(pitch), 99)

def _set_musicxml_title(xml_path: Path, title: str) -> None:
    if not Path(xml_path).is_file():
        return
    tree = ET.parse(str(xml_path))
    root = tree.getroot()

    work = root.find("work")
    if work is None:
        work = ET.Element("work")
        root.insert(0, work)
    wt = work.find("work-title")
    if wt is None:
        wt = ET.SubElement(work, "work-title")
    wt.text = title

    mt = root.find("movement-title")
    if mt is None:
        children = list(root)
        insert_at = next(
            (i + 1 for i, c in enumerate(children) if c.tag.rpartition("}")[2] == "work"),
            0,
        )
        mt = ET.Element("movement-title")
        root.insert(insert_at, mt)
    mt.text = title

    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True)


_MAX_MEASURES_PER_SYSTEM = 4


def _enforce_measures_per_system(xml_path: Path, max_measures: int = _MAX_MEASURES_PER_SYSTEM) -> None:
    """MusicXML 첫 번째 파트의 매 N번째 마디에 new-system 줄 바꿈을 삽입한다."""
    if max_measures < 1:
        return
    tree = ET.parse(str(xml_path))
    root = tree.getroot()

    # 네임스페이스 제거된 태그 이름으로 비교
    def _tag(el: ET.Element) -> str:
        return el.tag.rpartition("}")[2]

    first_part = next((el for el in root.iter() if _tag(el) == "part"), None)
    if first_part is None:
        return

    measures = [el for el in first_part if _tag(el) == "measure"]
    for idx, measure in enumerate(measures):
        if idx == 0 or idx % max_measures != 0:
            continue
        existing_print = next((el for el in measure if _tag(el) == "print"), None)
        if existing_print is not None:
            existing_print.set("new-system", "yes")
        else:
            print_el = ET.Element("print")
            print_el.set("new-system", "yes")
            measure.insert(0, print_el)

    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True)


def _musicxml_to_pdf(xml_path: Path, pdf_path: Path) -> Path:
    _enforce_measures_per_system(xml_path)
    pdf_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "xvfb-run", "-a",
        config.MUSESCORE_BIN, "-o", str(pdf_path), str(xml_path),
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=config.MUSESCORE_TIMEOUT)
    if result.returncode != 0 or not pdf_path.is_file():
        raise RuntimeError(
            f"MuseScore PDF export failed (exit={result.returncode}): {result.stderr.strip()}"
        )
    return pdf_path


_STEP_ALTER: dict[str, tuple[str, int]] = {
    "C": ("C", 0), "C#": ("C", 1), "DB": ("D", -1),
    "D": ("D", 0), "D#": ("D", 1), "EB": ("E", -1),
    "E": ("E", 0), "F": ("F", 0), "F#": ("F", 1),
    "GB": ("G", -1), "G": ("G", 0), "G#": ("G", 1),
    "AB": ("A", -1), "A": ("A", 0), "A#": ("A", 1),
    "BB": ("B", -1), "B": ("B", 0),
}

_KIND_MAP: dict[str, str] = {
    "": "major", "maj": "major",
    "min": "minor", "m": "minor",
    "dim": "diminished", "aug": "augmented",
    "sus2": "suspended-second", "sus4": "suspended-fourth",
    "7": "dominant", "dom7": "dominant",
    "maj7": "major-seventh", "m7": "minor-seventh",
}


def _build_harmony_element(chord_label: str) -> ET.Element | None:
    label = (chord_label or "").strip().split("/")[0]
    if not label or label.upper() in ("N", "NC", "X"):
        return None
    root_txt, _, qual = label.partition(":")
    root_txt = root_txt.strip().upper().replace("♯", "#").replace("♭", "B")
    step_alter = _STEP_ALTER.get(root_txt)
    if step_alter is None:
        return None
    step, alter = step_alter
    kind = _KIND_MAP.get(qual.strip().lower(), "major")
    harmony = ET.Element("harmony")
    root_el = ET.SubElement(harmony, "root")
    ET.SubElement(root_el, "root-step").text = step
    if alter != 0:
        ET.SubElement(root_el, "root-alter").text = str(alter)
    ET.SubElement(harmony, "kind").text = kind
    return harmony


def _inject_harmony(xml_path: Path, chords: list[dict], bpm: float, beats_per_bar: int = 4) -> None:
    if not chords or not Path(xml_path).is_file():
        return
    quarter_sec = 60.0 / max(float(bpm), 1.0)
    bar_sec = quarter_sec * beats_per_bar
    sorted_chords = sorted(chords, key=lambda c: float(c.get("start", 0)))

    def chord_at(t: float) -> str | None:
        label = None
        for c in sorted_chords:
            if float(c.get("start", 0)) <= t + 1e-3:
                label = str(c.get("chord", "N"))
            else:
                break
        return label

    tree = ET.parse(str(xml_path))
    root = tree.getroot()
    for part in root.iter():
        if part.tag.rpartition("}")[2] != "part":
            continue
        for measure in part:
            if measure.tag.rpartition("}")[2] != "measure":
                continue
            measure_num = int(measure.get("number", 1))
            label = chord_at((measure_num - 1) * bar_sec)
            if not label:
                continue
            harmony_el = _build_harmony_element(label)
            if harmony_el is None:
                continue
            children = list(measure)
            insert_at = len(children)
            for i, child in enumerate(children):
                if child.tag.rpartition("}")[2] in ("note", "direction"):
                    insert_at = i
                    break
            measure.insert(insert_at, harmony_el)
        break  # first part only
    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True)


def _export_scores(stem_dir: Path, job_dir: Path, analysis: dict[str, Any], outputs: dict[str, Path], *, title: str) -> dict[str, Path]:
    bpm = float(analysis["bpm"])
    beat_division = int(analysis.get("beatDivision", config.BEAT_DIVISION))
    beats_per_bar = int(analysis.get("beats", config.DEFAULT_BEATS))
    drum_xml = outputs.get("drums_musicxml")
    score_dir = job_dir / "score"
    guitar_score_dir = score_dir / "guitar"
    exported: dict[str, Path] = {}

    chords_json_path = outputs.get("guitar_chords_json")
    chords: list[dict] = []
    if chords_json_path is not None and Path(chords_json_path).is_file():
        chords = json.loads(Path(chords_json_path).read_text(encoding="utf-8"))
    melody_harmony_injected = False

    if outputs.get("vocal_melody_midi"):
        from bandi_score.melody.to_musicxml import melody_midi_to_musicxml

        xml = score_dir / f"{title}_vocal_melody.musicxml"
        exported["vocal_melody_musicxml"] = melody_midi_to_musicxml(
            outputs["vocal_melody_midi"], xml, tempo_bpm=bpm
        )
        _set_musicxml_title(exported["vocal_melody_musicxml"], title)
        if chords:
            _inject_harmony(exported["vocal_melody_musicxml"], chords, bpm, beats_per_bar)
            melody_harmony_injected = True
        exported["vocal_melody_pdf"] = _musicxml_to_pdf(
            exported["vocal_melody_musicxml"],
            score_dir / f"{title}_vocal_melody.pdf",
        )

    if outputs.get("guitar_chords_midi"):
        from bandi_score.guitar.from_melody import melody_midi_to_guitar_musicxml

        xml = guitar_score_dir / f"{title}_guitar_chords.musicxml"
        exported["guitar_chords_musicxml"] = melody_midi_to_guitar_musicxml(
            outputs["guitar_chords_midi"],
            xml,
            tempo_bpm=bpm,
            drum_musicxml_path=drum_xml,
            beat_division=beat_division,
            monophonic_onset=False,
            guitar_friendly=False,
        )
        _set_musicxml_title(exported["guitar_chords_musicxml"], title)
        if chords:
            _inject_harmony(exported["guitar_chords_musicxml"], chords, bpm, beats_per_bar)
        exported["guitar_chords_pdf"] = _musicxml_to_pdf(
            exported["guitar_chords_musicxml"],
            guitar_score_dir / f"{title}_guitar_chords.pdf",
        )

    if outputs.get("guitar_melody_midi"):
        from bandi_score.guitar.from_melody import melody_midi_to_guitar_musicxml

        xml = guitar_score_dir / f"{title}_guitar_melody.musicxml"
        exported["guitar_melody_musicxml"] = melody_midi_to_guitar_musicxml(
            outputs["guitar_melody_midi"],
            xml,
            tempo_bpm=bpm,
            drum_musicxml_path=drum_xml,
            beat_division=beat_division,
            guitar_friendly=True,
        )
        _set_musicxml_title(exported["guitar_melody_musicxml"], title)
        if chords:
            _inject_harmony(exported["guitar_melody_musicxml"], chords, bpm, beats_per_bar)
        exported["guitar_melody_pdf"] = _musicxml_to_pdf(
            exported["guitar_melody_musicxml"],
            guitar_score_dir / f"{title}_guitar_melody.pdf",
        )

    if outputs.get("bass_midi"):
        from export_bass_tab_pyin import midi_to_tab_notes, write_tab_musicxml

        xml = score_dir / f"{title}_bass.musicxml"
        tab_notes = midi_to_tab_notes(midi_path=outputs["bass_midi"], bpm=bpm, max_fret=12)
        write_tab_musicxml(
            tab_notes=tab_notes,
            output_xml=xml,
            title=f"{title} Bass",
            bpm=bpm,
            beats=int(analysis["beats"]),
            beat_type=int(analysis["beatType"]),
            fill_rest_divisions=3,
        )
        exported["bass_musicxml"] = xml
        exported["bass_pdf"] = _musicxml_to_pdf(
            exported["bass_musicxml"],
            score_dir / f"{title}_bass.pdf",
        )

    if outputs.get("piano_midi"):
        from bandi_score.melody.to_musicxml import piano_midi_to_musicxml

        xml = score_dir / f"{title}_piano.musicxml"
        exported["piano_musicxml"] = piano_midi_to_musicxml(outputs["piano_midi"], xml, tempo_bpm=bpm)
        _set_musicxml_title(exported["piano_musicxml"], title)
        exported["piano_pdf"] = _musicxml_to_pdf(
            exported["piano_musicxml"],
            score_dir / f"{title}_piano.pdf",
        )

    if drum_xml is not None and Path(drum_xml).is_file():
        drum_xml_dest = score_dir / f"{title}_drums.musicxml"
        if Path(drum_xml).resolve() != drum_xml_dest.resolve():
            shutil.copy2(str(drum_xml), str(drum_xml_dest))
        exported["drums_musicxml"] = drum_xml_dest
        _set_musicxml_title(exported["drums_musicxml"], title)
        exported["drums_pdf"] = _musicxml_to_pdf(
            exported["drums_musicxml"],
            score_dir / f"{title}_drums.pdf",
        )

    full_score_parts = [
        exported.get("vocal_melody_musicxml"),
        exported.get("guitar_chords_musicxml"),
        exported.get("guitar_melody_musicxml"),
        exported.get("bass_musicxml"),
        exported.get("drums_musicxml"),
        exported.get("piano_musicxml"),
    ]
    full_score_path = score_dir / f"{title}_full_score.musicxml"
    merged = _merge_musicxml_parts([p for p in full_score_parts if p is not None], full_score_path)
    if merged is not None:
        exported["full_score_musicxml"] = merged
        _set_musicxml_title(merged, title)
        if chords and not melody_harmony_injected:
            _inject_harmony(merged, chords, bpm, beats_per_bar)
        exported["full_score_pdf"] = _musicxml_to_pdf(
            merged,
            score_dir / f"{title}_full_score.pdf",
        )

    return exported


def _merge_musicxml_parts(part_files: list[Path], output_xml: Path) -> Path | None:
    existing = [Path(p) for p in part_files if Path(p).is_file()]
    if not existing:
        return None

    first_root = ET.parse(str(existing[0])).getroot()
    out_root = ET.Element(first_root.tag, dict(first_root.attrib))
    version = first_root.attrib.get("version")
    if version:
        out_root.set("version", version)

    work = first_root.find("work")
    if work is not None:
        out_root.append(deepcopy(work))
    movement_title = first_root.find("movement-title")
    if movement_title is not None:
        out_root.append(deepcopy(movement_title))

    out_part_list = ET.SubElement(out_root, "part-list")
    part_index = 1
    for xml_path in existing:
        root = ET.parse(str(xml_path)).getroot()
        part_list = root.find("part-list")
        parts = root.findall("part")
        if part_list is None or not parts:
            continue

        score_parts = part_list.findall("score-part")
        for i, part in enumerate(parts):
            new_id = f"P{part_index}"
            score_part = score_parts[i] if i < len(score_parts) else None
            if score_part is not None:
                score_part_copy = deepcopy(score_part)
            else:
                score_part_copy = ET.Element("score-part")
                ET.SubElement(score_part_copy, "part-name").text = f"Part {part_index}"
            score_part_copy.set("id", new_id)
            out_part_list.append(score_part_copy)

            part_copy = deepcopy(part)
            part_copy.set("id", new_id)
            out_root.append(part_copy)
            part_index += 1

    if part_index == 1:
        return None

    output_xml.parent.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(out_root).write(str(output_xml), encoding="utf-8", xml_declaration=True)
    return output_xml


def _write_manifest(job_dir: Path, title: str, analysis: dict[str, Any], outputs: dict[str, Path]) -> Path:
    manifest = {
        "title": title,
        "analysis": analysis,
        "outputs": {key: str(path) for key, path in sorted(outputs.items())},
        "resultPdf": "BandiBE currently serves classpath pdf/test.pdf for completed jobs.",
    }
    manifest_path = job_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest_path


def run_pipeline(job: dict[str, Any], stage_callback=None) -> tuple[dict[str, Any], dict[str, str]]:
    def stage(name: str) -> None:
        if stage_callback is not None:
            stage_callback(name)

    job_id = str(job["jobId"])
    job_dir = config.WORK_DIR / job_id
    _ensure_dir(job_dir)

    stage("FETCHING_SOURCE_MP3")
    source_mp3 = _download_source(job, job_dir)

    stage("SEPARATING_STEMS")
    stem_dir = _separate_stems(source_mp3, job_dir)

    title = _sanitize_title(str(job.get("title") or source_mp3.stem or stem_dir.name))

    stage("ANALYZING_RHYTHM")
    analysis = _analyze_rhythm(source_mp3, stem_dir)

    outputs: dict[str, Path] = {"source_mp3": source_mp3}

    stage("TRANSCRIBING_PARTS")
    _warm_torch_import()
    with ThreadPoolExecutor(max_workers=4) as executor:
        f_drums = executor.submit(_with_retry, _run_drums, stem_dir, job_dir, analysis)
        f_vocal = executor.submit(_with_retry, _run_vocal_melody, stem_dir, job_dir, analysis)
        f_guitar = executor.submit(_with_retry, _run_guitar, stem_dir, job_dir, analysis, dict(outputs))
        f_bass = executor.submit(_with_retry, _run_bass, stem_dir, job_dir, analysis)
        try:
            outputs.update(f_drums.result())
        except Exception as exc:
            print(f"[bandi-ai] drum transcription failed, using rule-based fallback: {exc}", flush=True)
            outputs.update(_generate_fallback_drums(stem_dir, job_dir, analysis, source_mp3))
        outputs.update(f_vocal.result())
        outputs.update(f_guitar.result())
        outputs.update(f_bass.result())

    stage("QUANTIZING_PARTS_TO_GRID")
    outputs.update(_quantize_parts_to_grid(stem_dir, job_dir, analysis, outputs))

    stage("BUILDING_ARRANGEMENT_INPUT")
    outputs.update(_build_arrangement_input(stem_dir, job_dir, analysis, outputs))

    stage("GENERATING_PIANO")
    outputs.update(_run_piano(stem_dir, job_dir, analysis))

    stage("EXPORTING_SCORES")
    outputs.update(_export_scores(stem_dir, job_dir, analysis, outputs, title=title))

    stage("FINALIZING")
    outputs["manifest"] = _write_manifest(job_dir, title, analysis, outputs)

    return analysis, {key: str(path) for key, path in sorted(outputs.items())}

