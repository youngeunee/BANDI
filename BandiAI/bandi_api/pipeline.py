from __future__ import annotations

import json
import shutil
import urllib.request
from pathlib import Path
from typing import Any

from bandi_api import config


def _ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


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


def _analyze_rhythm(stem_dir: Path) -> dict[str, Any]:
    from bandi_score.tempo.presets import resolve_drums_bpm

    drums_wav = stem_dir / "drums.wav"
    if not drums_wav.is_file():
        raise FileNotFoundError(f"drums.wav not found: {drums_wav}")
    bpm = float(resolve_drums_bpm(drums_wav))
    return {
        "bpm": bpm,
        "beats": config.DEFAULT_BEATS,
        "beatType": config.DEFAULT_BEAT_TYPE,
        "timeSignature": f"{config.DEFAULT_BEATS}/{config.DEFAULT_BEAT_TYPE}",
        "beatDivision": config.BEAT_DIVISION,
    }


def _run_drums_and_melody(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    from bandi_score.pipeline import run_score_pipeline

    result = run_score_pipeline(
        stem_dir=stem_dir,
        work_dir=job_dir,
        tempo_bpm=float(analysis["bpm"]),
        beat_division=int(analysis["beatDivision"]),
        melody_source="vocals" if (stem_dir / "vocals.wav").is_file() else None,
        melody_backend="pyin",
        guitar_source=None,
    )
    return {key: Path(value) for key, value in result.items() if isinstance(value, Path)}


def _run_bass(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    bass_wav = stem_dir / "bass.wav"
    if not bass_wav.is_file():
        return {}

    from export_bass_tab_pyin import midi_to_tab_notes, write_tab_musicxml
    from transcribe_bass_pyin import transcribe_bass_with_pyin

    midi_path = job_dir / "midi" / f"{stem_dir.name}_bass.mid"
    xml_path = job_dir / "score" / f"{stem_dir.name}_bass.musicxml"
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
    )
    tab_notes = midi_to_tab_notes(midi_path=midi_path, bpm=bpm, max_fret=12)
    write_tab_musicxml(
        tab_notes=tab_notes,
        output_xml=xml_path,
        title=f"{stem_dir.name} Bass",
        bpm=bpm,
        beats=int(analysis["beats"]),
        beat_type=int(analysis["beatType"]),
        fill_rest_divisions=3,
    )
    return {"bass_midi": midi_path, "bass_musicxml": xml_path}


def _run_piano(stem_dir: Path, job_dir: Path, analysis: dict[str, Any]) -> dict[str, Path]:
    piano_wav = stem_dir / "piano.wav"
    if not piano_wav.is_file():
        return {}

    from bandi_score.melody.to_musicxml import melody_midi_to_musicxml
    from bandi_score.melody.transcriber import extract_melody_midi_basic_pitch

    midi_path = job_dir / "midi" / f"{stem_dir.name}_piano.mid"
    xml_path = job_dir / "score" / f"{stem_dir.name}_piano.musicxml"
    extract_melody_midi_basic_pitch(
        piano_wav,
        midi_path,
        midi_tempo=float(analysis["bpm"]),
    )
    melody_midi_to_musicxml(
        midi_path,
        xml_path,
        tempo_bpm=float(analysis["bpm"]),
    )
    return {"piano_midi": midi_path, "piano_musicxml": xml_path}


def _write_manifest(job_dir: Path, analysis: dict[str, Any], outputs: dict[str, Path]) -> Path:
    manifest = {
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

    stage("ANALYZING_RHYTHM")
    analysis = _analyze_rhythm(stem_dir)

    outputs: dict[str, Path] = {"source_mp3": source_mp3}

    stage("TRANSCRIBING_DRUMS_MELODY")
    outputs.update(_run_drums_and_melody(stem_dir, job_dir, analysis))

    stage("TRANSCRIBING_BASS")
    outputs.update(_run_bass(stem_dir, job_dir, analysis))

    stage("TRANSCRIBING_PIANO")
    outputs.update(_run_piano(stem_dir, job_dir, analysis))

    stage("FINALIZING")
    outputs["manifest"] = _write_manifest(job_dir, analysis, outputs)

    return analysis, {key: str(path) for key, path in sorted(outputs.items())}

