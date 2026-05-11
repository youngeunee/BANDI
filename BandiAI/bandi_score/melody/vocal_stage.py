from __future__ import annotations

import argparse
import shutil
from pathlib import Path

VOCAL_FILENAMES = ("vocals.wav", "vocal.wav", "vocal.wave", "vocals.wave")

_VOCAL_MIN = 48
_VOCAL_MAX = 96
_ENABLE_POSTPROCESS = True


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} not found: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def hz_to_midi_pitch(f0: float) -> int:
    import numpy as np

    return int(round(69 + 12 * np.log2(f0 / 440.0)))


def _detect_tempo(audio: "np.ndarray", sr: int) -> float:
    import librosa
    import numpy as np

    tempo, _ = librosa.beat.beat_track(y=audio, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0])
    while bpm < 60:
        bpm *= 2
    while bpm > 240:
        bpm /= 2
    return bpm


def _quantize(t: float, step: float) -> float:
    return round(t / step) * step


def _remove_spikes(
    notes: "list[tuple[int, float, float]]",
    max_dur: float = 0.25,
    min_deviation: int = 5,
) -> "list[tuple[int, float, float]]":
    """
    Remove short notes that are outliers relative to their neighbours.

    Targets the pattern  A → X → B  where X is short and its pitch
    deviates significantly from the midpoint of A and B.

    max_dur       — only consider notes shorter than this (seconds)
    min_deviation — minimum semitone distance from the A-B midpoint
    """
    if len(notes) < 3:
        return notes

    keep = [True] * len(notes)
    for i in range(1, len(notes) - 1):
        pitch, start, end = notes[i]
        if end - start >= max_dur:
            continue
        prev_pitch = notes[i - 1][0]
        next_pitch = notes[i + 1][0]
        midpoint = (prev_pitch + next_pitch) / 2
        if abs(pitch - midpoint) >= min_deviation:
            keep[i] = False

    return [n for n, k in zip(notes, keep) if k]


def _snap_to_scale(
    notes: "list[tuple[int, float, float]]",
    top_n: int = 8,
    max_snap: int = 2,
) -> "list[tuple[int, float, float]]":
    """
    Snap MIDI pitches to the most-used pitch classes in the song.

    Rather than requiring a known key, we derive the 'scale' from the
    pitch-class histogram of the detected notes themselves.  pyin's
    ±1-2 semitone errors are small enough that the histogram still
    reflects the true scale tones.

    top_n   — how many pitch classes to keep (8 covers major + one blue note)
    max_snap — only snap if the nearest scale tone is within this many semitones
    """
    import numpy as np
    from collections import Counter

    if not notes:
        return notes

    # Build pitch-class histogram weighted by note duration
    pc_weight: dict[int, float] = {}
    for pitch, start, end in notes:
        pc = pitch % 12
        pc_weight[pc] = pc_weight.get(pc, 0.0) + (end - start)

    top_pcs = {pc for pc, _ in Counter(pc_weight).most_common(top_n)}

    result: list[tuple[int, float, float]] = []
    for pitch, start, end in notes:
        pc = pitch % 12
        if pc in top_pcs:
            result.append((pitch, start, end))
            continue

        # Nearest pitch class in top_pcs (wrap-around semitone distance)
        def _dist(tpc: int) -> int:
            d = (tpc - pc) % 12
            return min(d, 12 - d)

        nearest_pc = min(top_pcs, key=_dist)
        delta = (nearest_pc - pc + 6) % 12 - 6  # map to [-6, 5]

        if abs(delta) <= max_snap:
            result.append((pitch + delta, start, end))
        else:
            result.append((pitch, start, end))

    return result


def _fix_octave_jumps(pitches: "list[int | None]", n_passes: int = 3) -> "list[int | None]":
    """
    Fix phrase-level octave errors from pyin.

    For each voiced segment, compare its median to the medians of the
    nearest non-trivial neighbours (skipping tiny blip segments).
    If the difference is within ±3 semitones of ±12, shift the segment
    by ∓12.  Runs n_passes times so that correcting one segment can
    unlock correction of adjacent ones.
    """
    import numpy as np

    result = list(pitches)

    for _ in range(n_passes):
        # Re-collect segments each pass (corrections may split/merge boundaries)
        segments: list[tuple[int, int]] = []
        i = 0
        while i < len(result):
            if result[i] is not None:
                j = i
                while j < len(result) and result[j] is not None:
                    j += 1
                segments.append((i, j))
                i = j
            else:
                i += 1

        if len(segments) < 2:
            break

        seg_medians = [
            float(np.median([result[k] for k in range(s, e)]))
            for s, e in segments
        ]

        for idx, (start, end) in enumerate(segments):
            seg_med = seg_medians[idx]

            # Build reference from up to 3 nearest neighbours on each side,
            # skipping segments shorter than 3 frames (blips).
            neighbours: list[float] = []
            for direction in (-1, 1):
                j = idx + direction
                collected = 0
                while 0 <= j < len(segments) and collected < 3:
                    if segments[j][1] - segments[j][0] >= 3:
                        neighbours.append(seg_medians[j])
                        collected += 1
                    j += direction

            if not neighbours:
                continue

            ref = float(np.median(neighbours))
            diff = seg_med - ref

            for octave_err in (12, -12):
                if abs(diff - octave_err) <= 3:
                    shift = -octave_err
                    for k in range(start, end):
                        if result[k] is not None:
                            corrected = result[k] + shift
                            if _VOCAL_MIN <= corrected <= _VOCAL_MAX:
                                result[k] = corrected
                    # Update cached median for subsequent neighbours
                    seg_medians[idx] = seg_med + shift
                    break

    return result


def _run_bve(
    vocals_wav: Path,
    work_dir: Path,
    song_name: str,
    model_name: str = "UVR-BVE-4B_SN-44100-2.pth",
    device: str = "cpu",
) -> Path:
    """
    Run Backing Vocal Extractor on a Demucs-separated vocals.wav.

    Returns the path to the lead-vocal-only wav.  Output is cached under
    work_dir/bve/<song_name>/ so the model is not re-run on subsequent calls.
    """
    try:
        from audio_separator.separator import Separator
    except ModuleNotFoundError:
        raise RuntimeError(
            "audio-separator not installed. Run: pip install 'audio-separator[cpu]'"
        )

    bve_dir = work_dir / song_name / "bve"
    ensure_dir(bve_dir)

    # Canonical output names
    lead_dst = bve_dir / "main_melody.wav"
    chorus_dst = bve_dir / "chorus.wav"
    if lead_dst.exists():
        print(f"[INFO] reuse BVE lead vocal: {lead_dst}")
        return lead_dst

    print(f"[INFO] running BVE ({model_name}) on {vocals_wav.name} ...")
    import logging

    sep = Separator(
        output_dir=str(bve_dir),
        model_file_dir=str(work_dir / "models"),
        output_format="WAV",
        log_level=logging.WARNING,
    )
    sep.load_model(model_name)
    output_files = sep.separate(str(vocals_wav))

    # audio-separator may return bare filenames; resolve against bve_dir
    def _resolve(f: str) -> Path:
        p = Path(f)
        return p if p.exists() else bve_dir / p.name

    resolved = [_resolve(f) for f in output_files]
    # BVE naming: (Vocals) = extracted backing, (Instrumental) = lead vocal residual
    lead_files = [p for p in resolved if "(Instrumental)" in p.name and p.exists()]
    chorus_files = [p for p in resolved if "(Vocals)" in p.name and p.exists()]
    if not lead_files:
        existing = [p for p in resolved if p.exists()]
        if not existing:
            raise RuntimeError(f"BVE produced no output files. Got: {output_files}")
        lead_files = existing
    lead = max(lead_files, key=lambda p: p.stat().st_size)
    if lead != lead_dst:
        shutil.move(str(lead), str(lead_dst))

    if chorus_files:
        chorus = max(chorus_files, key=lambda p: p.stat().st_size)
        if chorus != chorus_dst:
            shutil.move(str(chorus), str(chorus_dst))

    # Remove leftover separator-named files so only canonical names remain.
    for p in list(bve_dir.glob("*.wav")):
        if p.name in {lead_dst.name, chorus_dst.name}:
            continue
        if "(Instrumental)" in p.name or "(Vocals)" in p.name:
            p.unlink(missing_ok=True)

    print(f"[INFO] BVE lead vocal: {lead_dst}")
    if chorus_dst.exists():
        print(f"[INFO] BVE chorus vocal: {chorus_dst}")
    return lead_dst


def _extract_lyrics(vocals_wav: Path) -> "list[tuple[str, float]]":
    """
    Transcribe vocals with Whisper and return (word, start_time) pairs.
    Returns empty list if Whisper is unavailable or transcription fails.
    """
    try:
        import whisper
        if not hasattr(whisper, "load_model"):
            raise ImportError("not openai-whisper")
    except Exception:
        print("[WARN] openai-whisper not available — skipping lyrics")
        return []

    try:
        print(f"[INFO] transcribing lyrics with Whisper ...")
        model = whisper.load_model("base")
        result = model.transcribe(
            str(vocals_wav),
            language=None,
            word_timestamps=True,
            fp16=False,
        )

        words: list[tuple[str, float]] = []
        for seg in (result.get("segments") or []) if result else []:
            if seg is None:
                continue
            for w in (seg.get("words") or []):
                if w is None:
                    continue
                text = (w.get("word") or "").strip()
                start = float(w.get("start") or 0.0)
                if text:
                    words.append((text, start))

        # Fallback: if word timestamps are unavailable, use segment starts.
        if not words:
            for seg in (result.get("segments") or []) if result else []:
                if seg is None:
                    continue
                text = (seg.get("text") or "").strip()
                start = float(seg.get("start") or 0.0)
                if text:
                    words.append((text, start))

        print(f"[INFO] lyrics words: {len(words)}")
        return words
    except Exception:
        import traceback
        traceback.print_exc()
        print("[WARN] lyrics extraction failed — skipping")
        return []


def _preprocess_vocal(audio: "np.ndarray", sr: int, apply_hpss: bool = True) -> "np.ndarray":
    """
    Clean up a Demucs-separated vocal track before pitch detection:
      1. HPSS (margin=1.0, gentle) — attenuates drum/percussive bleed
         without touching quiet sustained vocals
      2. Bandpass 80–1400 Hz — keeps vocal fundamental range (C3–C6)
         with a bit of headroom on both ends
    """
    import librosa
    import numpy as np
    from scipy.signal import butter, sosfilt

    signal = audio
    if apply_hpss:
        # margin=1.0 is gentler: quiet vocals stay classified as harmonic
        harmonic, _ = librosa.effects.hpss(audio, margin=1.0)
        signal = harmonic

    # bandpass: slightly wider than before to preserve soft onsets
    sos = butter(2, [80.0, 1400.0], btype="bandpass", fs=sr, output="sos")
    filtered = sosfilt(sos, signal).astype(np.float32)

    return filtered


def extract_vocal_melody(
    input_wav: Path,
    output_mid: Path,
    sample_rate: int = 44100,
    hop_length: int = 1024,
    min_note_duration: float = 0.1,
    max_note_duration: float = 2.0,
    min_pitch: int = _VOCAL_MIN,
    max_pitch: int = _VOCAL_MAX,
    rms_threshold: float | None = None,
    min_voiced_run_frames: int = 4,
    adaptive_range: bool = True,
    quantize: bool = True,
    quantize_grid: float = 0.5,
    detector: str = "pyin",
    crepe_model: str = "full",
    crepe_confidence_threshold: float = 0.5,
    bpm: float | None = None,
    apply_hpss: bool = True,
) -> Path:
    """
    Extract the main vocal melody from a vocal wav file.

    detector: "pyin" (librosa, CPU-only) or "crepe" (neural network, more accurate)
    """
    try:
        import librosa
        import numpy as np
        import pretty_midi
        from scipy.ndimage import median_filter
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(
            f"Missing dependency: {missing}. Install with: pip install librosa pretty_midi numpy scipy"
        ) from exc

    ensure_exists(input_wav, "input vocal wav")
    ensure_dir(output_mid.parent)

    audio, _ = librosa.load(str(input_wav), sr=sample_rate, mono=True)
    if audio.size == 0:
        raise ValueError(f"Empty audio file: {input_wav}")

    if bpm is None:
        bpm = _detect_tempo(audio, sample_rate)
        print(f"[INFO] auto-detected tempo: {bpm:.1f} BPM")
    else:
        print(f"[INFO] using fixed BPM: {bpm:.1f}")
    audio_clean = _preprocess_vocal(audio, sample_rate, apply_hpss=apply_hpss)
    if apply_hpss:
        print("[INFO] preprocessed: HPSS harmonic + bandpass")
    else:
        print("[INFO] preprocessed: bandpass only (HPSS disabled)")
    beat_sec = 60.0 / bpm
    grid_step = beat_sec * quantize_grid
    print(f"[INFO] detected tempo: {bpm:.1f} BPM  →  grid step: {grid_step*1000:.1f} ms")

    # --- pitch detection ---
    if detector == "crepe":
        import torch
        import torchcrepe
        audio_tensor = torch.tensor(audio_clean).unsqueeze(0)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        f0_raw, confidence = torchcrepe.predict(
            audio_tensor,
            sample_rate,
            hop_length=hop_length,
            fmin=librosa.note_to_hz("C3"),
            fmax=librosa.note_to_hz("C6"),
            model=crepe_model,
            decoder=torchcrepe.decode.viterbi,
            return_periodicity=True,
            batch_size=2048,
            device=device,
        )
        f0 = f0_raw.squeeze().numpy()
        confidence = confidence.squeeze().numpy()
        voiced_flag = confidence >= crepe_confidence_threshold
        times = np.arange(len(f0)) * hop_length / sample_rate
        print(f"[INFO] CREPE voiced frames (conf>={crepe_confidence_threshold}): {int(voiced_flag.sum())} / {len(f0)}")
    else:
        f0, voiced_flag, _ = librosa.pyin(
            audio_clean,
            fmin=librosa.note_to_hz("C3"),
            fmax=librosa.note_to_hz("C6"),
            sr=sample_rate,
            hop_length=hop_length,
        )
        times = librosa.times_like(f0, sr=sample_rate, hop_length=hop_length)

    # Align all arrays to the same length
    rms_full = librosa.feature.rms(y=audio, hop_length=hop_length)[0]
    n = min(len(f0), len(voiced_flag), len(times), len(rms_full))
    f0 = f0[:n]
    voiced_flag = voiced_flag[:n]
    times = times[:n]
    rms = rms_full[:n]

    f0 = np.where(voiced_flag, f0, np.nan)

    # --- RMS energy gate on original audio ---
    # Adaptive threshold: 15th percentile of non-silent frames.
    # Scales automatically with each song's loudness.
    if rms_threshold is None:
        nonzero = rms[rms > 0]
        rms_threshold = max(float(np.percentile(nonzero, 10)) if len(nonzero) else 0.01, 0.01)
        print(f"[INFO] adaptive RMS threshold: {rms_threshold:.4f}")
    energy_mask = rms >= rms_threshold

    voiced_count = int(np.sum(voiced_flag & energy_mask))
    print(f"[INFO] voiced+energy frames: {voiced_count} / {len(f0)}")

    # --- raw pitch extraction (voiced + sufficient energy) ---
    raw_pitches: list[int | None] = []
    for hz, is_voiced, has_energy in zip(f0, voiced_flag, energy_mask):
        if not is_voiced or not has_energy or hz is None or np.isnan(hz) or hz <= 0:
            raw_pitches.append(None)
            continue
        pitch = hz_to_midi_pitch(float(hz))
        raw_pitches.append(pitch if min_pitch <= pitch <= max_pitch else None)

    # --- postprocess (disabled by request) ---
    if _ENABLE_POSTPROCESS:
        # median smoothing: window=9 smooths vibrato-induced pitch jitter
        pitch_arr = np.array([p if p is not None else -1 for p in raw_pitches], dtype=float)
        voiced_mask = pitch_arr >= 0
        smoothed = median_filter(pitch_arr, size=9)
        smoothed = np.where(voiced_mask, smoothed, -1)
        raw_pitches = [int(round(v)) if v >= 0 else None for v in smoothed]

        voiced_pitches = [p for p in raw_pitches if p is not None]
        if voiced_pitches:
            median_pitch = float(np.median(voiced_pitches))
            print(f"[INFO] median detected pitch: {median_pitch:.1f}")

        # local octave jump correction
        raw_pitches = _fix_octave_jumps(raw_pitches)

        # adaptive pitch-range refinement
        if adaptive_range:
            voiced_after = [p for p in raw_pitches if p is not None]
            if len(voiced_after) >= 24:
                q_lo = int(np.percentile(voiced_after, 10))
                q_hi = int(np.percentile(voiced_after, 90))
                adaptive_min = max(min_pitch, q_lo - 2)
                adaptive_max = min(max_pitch, q_hi + 2)

                if adaptive_min < adaptive_max:
                    raw_pitches = [
                        p if (p is not None and adaptive_min <= p <= adaptive_max) else None
                        for p in raw_pitches
                    ]
                    print(f"[INFO] adaptive pitch range: {adaptive_min}..{adaptive_max}")

        # onset gating: keep only frames after first stable voiced run
        onset_idx = 0
        run = 0
        found_onset = False
        for i, p in enumerate(raw_pitches):
            if p is not None:
                run += 1
                if run >= min_voiced_run_frames:
                    onset_idx = i - min_voiced_run_frames + 1
                    found_onset = True
                    break
            else:
                run = 0

        if found_onset and onset_idx > 0:
            for i in range(onset_idx):
                raw_pitches[i] = None
    else:
        print("[INFO] postprocess disabled: smoothing/octave-fix/adaptive-range/onset-gating/quantize/spike-removal")

    # --- note segmentation ---
    notes: list[tuple[int, float, float]] = []
    current_pitch: int | None = None
    start_time: float | None = None

    for i, pitch in enumerate(raw_pitches):
        t = float(times[i])

        # Force-close a note that has been going too long (catches sustained background tones).
        if current_pitch is not None and start_time is not None:
            if t - start_time > max_note_duration:
                notes.append((current_pitch, start_time, start_time + max_note_duration))
                current_pitch = pitch
                start_time = t
                if pitch is None:
                    current_pitch = None
                    start_time = None
                continue

        if pitch is None:
            if current_pitch is not None and start_time is not None:
                if t - start_time >= min_note_duration:
                    notes.append((current_pitch, start_time, t))
                current_pitch = None
                start_time = None
            continue

        if current_pitch is None:
            current_pitch = pitch
            start_time = t
        elif abs(pitch - current_pitch) > 1:
            if start_time is not None and t - start_time >= min_note_duration:
                notes.append((current_pitch, start_time, t))
            current_pitch = pitch
            start_time = t

    if current_pitch is not None and start_time is not None:
        end_time = float(times[-1])
        if end_time - start_time >= min_note_duration:
            notes.append((current_pitch, start_time, min(end_time, start_time + max_note_duration)))

    # --- quantization ---
    if _ENABLE_POSTPROCESS and quantize and grid_step > 0:
        quantized: list[tuple[int, float, float]] = []
        prev_end = 0.0
        for pitch, start, end in sorted(notes, key=lambda x: x[1]):
            qs = max(_quantize(start, grid_step), prev_end)
            qe = _quantize(end, grid_step)
            if qe <= qs:
                qe = qs + grid_step
            quantized.append((pitch, qs, qe))
            prev_end = qe
        notes = quantized

    # --- spike removal ---
    if _ENABLE_POSTPROCESS:
        notes = _remove_spikes(notes)

    # --- lyrics ---
    lyrics = _extract_lyrics(input_wav)

    # --- write MIDI ---
    pm = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    inst = pretty_midi.Instrument(program=0, name="Vocal Melody")

    for pitch, start, end in notes:
        if end <= start:
            continue
        inst.notes.append(
            pretty_midi.Note(velocity=90, pitch=int(pitch), start=float(start), end=float(end))
        )

    pm.instruments.append(inst)

    # Attach each word to the nearest note onset (or keep original time if no notes)
    if lyrics:
        note_starts = [n.start for n in inst.notes]
        for word, t in lyrics:
            if note_starts:
                lyric_time = min(note_starts, key=lambda s: abs(s - t))
            else:
                lyric_time = float(t)
            pm.lyrics.append(pretty_midi.Lyric(word, lyric_time))
        pm.lyrics.sort(key=lambda l: l.time)
        print(f"[INFO] lyrics words attached: {len(pm.lyrics)}")

    pm.write(str(output_mid))

    print(f"[INFO] vocal notes: {len(inst.notes)}")
    return output_mid


def process_vocal(
    vocals_wav: Path,
    work_dir: Path,
    device: str = "cpu",
    quantize: bool = True,
    quantize_grid: float = 0.5,
    bve: bool = False,
    bve_model: str = "UVR-BVE-4B_SN-44100-2.pth",
    detector: str = "pyin",
    bpm: float | None = None,
    adaptive_range: bool = True,
) -> Path:
    song_name = vocals_wav.parent.name
    vocal_midi_dir = work_dir / song_name / "midi"

    input_wav = vocals_wav
    if bve:
        input_wav = _run_bve(
            vocals_wav=vocals_wav,
            work_dir=work_dir,
            song_name=song_name,
            model_name=bve_model,
            device=device,
        )

    return extract_vocal_melody(
        input_wav=input_wav,
        output_mid=vocal_midi_dir / "melody.mid",
        quantize=quantize,
        quantize_grid=quantize_grid,
        detector=detector,
        bpm=bpm,
        adaptive_range=adaptive_range,
        apply_hpss=not bve,
    )


def _collect_vocal_candidates(root: Path) -> list[Path]:
    candidates: list[Path] = []
    for name in VOCAL_FILENAMES:
        candidates.extend(root.rglob(name))
    return [p for p in candidates if p.is_file()]


def find_existing_vocals_wav(input_audio: Path, work_dir: Path) -> Path:
    normalized_name = input_audio.name.lower()

    if input_audio.exists() and input_audio.is_file() and normalized_name in VOCAL_FILENAMES:
        return input_audio

    if input_audio.exists() and input_audio.is_dir():
        inside = _collect_vocal_candidates(input_audio)
        if inside:
            return max(inside, key=lambda p: p.stat().st_mtime)

    song_stem = input_audio.stem if input_audio.suffix else input_audio.name
    roots = [work_dir, Path.cwd()]
    candidates: list[Path] = []

    safe_song_stem = song_stem not in {"", ".", ".."} and "/" not in song_stem and "\\" not in song_stem
    if safe_song_stem:
        for root in roots:
            for name in VOCAL_FILENAMES:
                candidates.extend(root.rglob(f"{song_stem}/{name}"))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        for root in roots:
            candidates.extend(_collect_vocal_candidates(root))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        raise FileNotFoundError(
            "No vocal wav found. Expected one of vocals.wav/vocal.wav/vocal.wave under input folder, work-dir, or cwd."
        )

    return max(candidates, key=lambda p: p.stat().st_mtime)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Find existing vocal wav file and convert main melody to MIDI with pyin.",
    )
    parser.add_argument("input_audio", type=Path, help="Song filename, folder path, or direct vocal wav path")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./result"),
        help="Working directory where existing separated files are searched",
    )
    parser.add_argument("--device", type=str, default="cpu", choices=["cpu", "cuda"])
    parser.add_argument("--no-quantize", action="store_true", help="Disable beat-grid quantization")
    parser.add_argument("--bve", dest="bve", action="store_true", default=True, help="Run Backing Vocal Extractor before pitch detection (default: on)")
    parser.add_argument("--no-bve", dest="bve", action="store_false", help="Disable BVE and use vocals.wav directly")
    parser.add_argument("--bve-model", type=str, default="UVR-BVE-4B_SN-44100-2.pth", help="BVE model name")
    parser.add_argument("--detector", type=str, default="pyin", choices=["pyin", "crepe"], help="Pitch detector")
    parser.add_argument("--bpm", type=float, default=None, help="Override BPM (skips auto-detection)")
    parser.add_argument("--quantize-grid", type=float, default=0.5, help="Quantization grid in beats (default: 0.5 = eighth note)")
    parser.add_argument("--no-adaptive-range", action="store_true", help="Disable adaptive per-song pitch range")

    args, extras = parser.parse_known_args(argv)

    for token in extras:
        if "=" not in token:
            raise ValueError(f"Unknown argument: {token}")
        key, value = token.split("=", 1)
        key = key.strip().lower()
        value = value.strip()

        if key == "device":
            if value not in {"cpu", "cuda"}:
                raise ValueError("device must be one of: cpu, cuda")
            args.device = value
        elif key in {"work_dir", "workdir"}:
            args.work_dir = Path(value)
        else:
            raise ValueError(f"Unsupported key=value option: {key}")

    return args


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        ensure_dir(args.work_dir)

        vocals_wav = find_existing_vocals_wav(input_audio=args.input_audio, work_dir=args.work_dir)
        print(f"[INFO] reuse vocal wav: {vocals_wav}")

        quantize = not getattr(args, "no_quantize", False)
        vocal_mid = process_vocal(
            vocals_wav=vocals_wav,
            work_dir=args.work_dir,
            device=args.device,
            quantize=quantize,
            quantize_grid=getattr(args, "quantize_grid", 0.5),
            bve=getattr(args, "bve", False),
            bve_model=getattr(args, "bve_model", "UVR-BVE-4B_SN-44100-2.pth"),
            detector=getattr(args, "detector", "pyin"),
            bpm=getattr(args, "bpm", None),
            adaptive_range=not getattr(args, "no_adaptive_range", False),
        )
    except Exception as exc:
        import traceback
        traceback.print_exc()
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] complete: {vocal_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
