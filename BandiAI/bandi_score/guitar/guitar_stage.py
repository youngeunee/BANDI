from __future__ import annotations

import argparse
from collections import defaultdict
from pathlib import Path

from demucs_stage import ensure_dir, ensure_exists


def other_wav_to_midi(
    input_wav: Path,
    output_mid: Path,
    bpm: float = 120.0,
    sample_rate: int = 22050,
    n_fft: int = 4096,
    hop_length: int = 512,
    top_k: int = 4,
) -> Path:
    try:
        import librosa
        import numpy as np
        import pretty_midi
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(
            f"Missing dependency: {missing}. Install with: pip install librosa pretty_midi numpy"
        ) from exc

    ensure_exists(input_wav, "other wav")
    ensure_dir(output_mid.parent)

    y, sr = librosa.load(str(input_wav), sr=sample_rate, mono=True)
    stft_mag = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop_length))
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)

    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    onset_frames = librosa.onset.onset_detect(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
        units="frames",
        backtrack=True,
    )

    if len(onset_frames) == 0:
        onset_frames = np.array([0], dtype=int)

    total_frames = stft_mag.shape[1]
    boundaries = list(map(int, onset_frames)) + [total_frames]
    boundaries = [max(0, min(total_frames - 1, b)) for b in boundaries[:-1]] + [total_frames]

    rms = librosa.feature.rms(S=stft_mag)[0]
    rms_min = float(rms.min()) if len(rms) else 0.0
    rms_range = float(rms.max() - rms_min) if len(rms) else 0.0

    midi = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    inst = pretty_midi.Instrument(program=27, name="Guitar Other")

    low_idx = np.where((freqs >= 80) & (freqs <= 1200))[0]

    for i in range(len(boundaries) - 1):
        start_f = boundaries[i]
        end_f = boundaries[i + 1]

        if end_f <= start_f + 1:
            continue

        seg = stft_mag[:, start_f:end_f]
        if seg.size == 0:
            continue

        avg_spec = seg.mean(axis=1)
        band = avg_spec[low_idx]
        if band.size == 0:
            continue

        k = min(top_k, len(band))
        rel = np.argpartition(band, -k)[-k:]
        rel = rel[np.argsort(band[rel])[::-1]]

        top_energy = float(band[rel[0]]) if len(rel) else 0.0
        if top_energy <= 0:
            continue

        pitches: list[int] = []
        for r in rel:
            energy = float(band[r])
            if energy < top_energy * 0.28:
                continue

            f = float(freqs[low_idx[r]])
            pitch = int(round(librosa.hz_to_midi(f)))
            if pitch < 40 or pitch > 88:
                continue
            if any(abs(pitch - p) <= 1 for p in pitches):
                continue
            pitches.append(pitch)

        if not pitches:
            continue

        start_t = float(librosa.frames_to_time(start_f, sr=sr, hop_length=hop_length))
        end_t = float(librosa.frames_to_time(end_f, sr=sr, hop_length=hop_length))
        if end_t - start_t < 0.08:
            end_t = start_t + 0.08

        seg_rms = float(rms[start_f:min(end_f, len(rms))].mean()) if len(rms) else 0.0
        if rms_range > 1e-8:
            velocity = int(np.clip(50 + ((seg_rms - rms_min) / rms_range) * 75, 1, 127))
        else:
            velocity = 90

        for p in pitches:
            inst.notes.append(
                pretty_midi.Note(
                    velocity=velocity,
                    pitch=int(p),
                    start=start_t,
                    end=end_t,
                )
            )

    midi.instruments.append(inst)
    midi.write(str(output_mid))
    print(f"[INFO] guitar notes: {len(inst.notes)}")
    return output_mid


def split_other_midi_to_roles(other_mid: Path, output_dir: Path, bpm: float = 120.0) -> tuple[Path, Path]:
    try:
        import pretty_midi
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(f"Missing dependency: {missing}. Install with: pip install pretty_midi") from exc

    ensure_exists(other_mid, "other MIDI")
    ensure_dir(output_dir)

    midi = pretty_midi.PrettyMIDI(str(other_mid))

    notes = []
    for midi_inst in midi.instruments:
        if midi_inst.is_drum:
            continue
        notes.extend(midi_inst.notes)

    groups = defaultdict(list)
    for note in notes:
        onset = round(note.start, 2)
        groups[onset].append(note)

    chord_notes = []
    lead_notes = []

    for ns in groups.values():
        if len(ns) >= 2:
            chord_notes.extend(ns)
        else:
            note = ns[0]
            duration = note.end - note.start
            if note.pitch < 55 and duration >= 0.25:
                chord_notes.append(note)
            else:
                lead_notes.append(note)

    def save_role_midi(role_notes, program: int, name: str) -> Path:
        pm = pretty_midi.PrettyMIDI(initial_tempo=bpm)
        inst = pretty_midi.Instrument(program=program, name=name)

        for n in role_notes:
            inst.notes.append(
                pretty_midi.Note(
                    velocity=n.velocity,
                    pitch=n.pitch,
                    start=n.start,
                    end=n.end,
                )
            )

        pm.instruments.append(inst)

        out_path = output_dir / f"{name}.mid"
        pm.write(str(out_path))
        return out_path

    chord_mid = save_role_midi(
        chord_notes,
        program=26,
        name="chord_role_guitar1",
    )

    lead_mid = save_role_midi(
        lead_notes,
        program=29,
        name="lead_role_guitar2",
    )

    return chord_mid, lead_mid


def process_guitar(other_wav: Path, work_dir: Path, bpm: float = 120.0) -> tuple[Path, Path, Path]:
    other_midi_dir = work_dir / "midi" / "guitar"
    other_mid = other_wav_to_midi(
        input_wav=other_wav,
        output_mid=other_midi_dir / "other.mid",
        bpm=bpm,
    )

    role_dir = work_dir / "roles" / "guitar"
    chord_mid, lead_mid = split_other_midi_to_roles(
        other_mid=other_mid,
        output_dir=role_dir,
        bpm=bpm,
    )

    return other_mid, chord_mid, lead_mid


def find_existing_other_wav(input_audio: Path, work_dir: Path) -> Path:
    if input_audio.exists() and input_audio.is_file() and input_audio.name.lower() == "other.wav":
        return input_audio

    song_stem = input_audio.stem if input_audio.suffix else input_audio.name
    roots = [work_dir, Path.cwd()]

    candidates: list[Path] = []

    for root in roots:
        candidates.extend(root.rglob(f"{song_stem}/other.wav"))

    if not candidates:
        for root in roots:
            candidates.extend(root.rglob("other.wav"))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        raise FileNotFoundError(
            "No existing other.wav found. Put separated result under work-dir/cwd, "
            "for example: separated/<model>/<song_name>/other.wav"
        )

    return max(candidates, key=lambda p: p.stat().st_mtime)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Convert existing other.wav (from Demucs output) to guitar MIDI.",
    )
    parser.add_argument(
        "input_audio",
        type=Path,
        help="Song filename (e.g. happy.mp3) or direct other.wav path",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./guitar_stage_output"),
        help="Working directory where existing separated files are searched",
    )
    parser.add_argument(
        "--bpm",
        type=float,
        default=120.0,
        help="Tempo in BPM (e.g. --bpm=180). Will be replaced by drum MIDI BPM when available.",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="cpu",
        choices=["cpu", "cuda"],
        help="Compatibility option (not used when reusing existing stems)",
    )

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

        other_wav = find_existing_other_wav(
            input_audio=args.input_audio,
            work_dir=args.work_dir,
        )
        print(f"[INFO] reuse other wav: {other_wav}")

        print(f"[INFO] BPM: {args.bpm}")
        other_mid, chord_mid, lead_mid = process_guitar(
            other_wav=other_wav,
            work_dir=args.work_dir,
            bpm=args.bpm,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] guitar source MIDI: {other_mid}")
    print(f"[OK] chord role MIDI  : {chord_mid}")
    print(f"[OK] lead role MIDI   : {lead_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
