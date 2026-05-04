from __future__ import annotations

import argparse
from pathlib import Path

from demucs_stage import ensure_dir, ensure_exists

DRUM_FILENAMES = ("drums.wav", "drum.wav", "drum.wave", "drums.wave")


def _classify_drum_pitch(
    spectrum,
    sr: int,
    n_fft: int,
):
    import numpy as np

    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)

    low = float(spectrum[(freqs >= 20) & (freqs < 180)].mean())
    mid = float(spectrum[(freqs >= 180) & (freqs < 2000)].mean())
    high = float(spectrum[(freqs >= 2000) & (freqs < 12000)].mean())

    if low > mid * 1.2 and low > high * 1.5:
        return 36  # Kick
    if high > mid * 1.15:
        return 42  # Closed hi-hat
    return 38  # Snare


def drums_wav_to_midi(
    input_wav: Path,
    output_mid: Path,
    sample_rate: int = 22050,
    n_fft: int = 2048,
    hop_length: int = 512,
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

    ensure_exists(input_wav, "drums wav")
    ensure_dir(output_mid.parent)

    y, sr = librosa.load(str(input_wav), sr=sample_rate, mono=True)
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)

    onset_frames = librosa.onset.onset_detect(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
        units="frames",
        backtrack=True,
    )
    onset_times = librosa.frames_to_time(onset_frames, sr=sr, hop_length=hop_length)

    stft_mag = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop_length))

    if len(onset_env) > 0:
        env_min = float(onset_env.min())
        env_range = float(onset_env.max() - env_min)
    else:
        env_min = 0.0
        env_range = 0.0

    midi = pretty_midi.PrettyMIDI(initial_tempo=120)
    drum_inst = pretty_midi.Instrument(program=0, is_drum=True, name="Drum Track")

    for frame, t in zip(onset_frames, onset_times):
        frame = int(np.clip(frame, 0, stft_mag.shape[1] - 1))
        spectrum = stft_mag[:, frame]
        pitch = _classify_drum_pitch(spectrum=spectrum, sr=sr, n_fft=n_fft)

        if frame < len(onset_env):
            value = float(onset_env[frame])
        else:
            value = env_min

        if env_range > 1e-8:
            velocity = int(np.clip(55 + ((value - env_min) / env_range) * 72, 1, 127))
        else:
            velocity = 90

        start = float(t)
        end = float(start + 0.08)
        drum_inst.notes.append(
            pretty_midi.Note(
                velocity=velocity,
                pitch=pitch,
                start=start,
                end=end,
            )
        )

    midi.instruments.append(drum_inst)
    midi.write(str(output_mid))

    print(f"[INFO] drum events: {len(drum_inst.notes)}")
    return output_mid


def process_drums(drums_wav: Path, work_dir: Path) -> Path:
    drums_midi_dir = work_dir / "midi" / "drums"
    drums_mid = drums_wav_to_midi(
        input_wav=drums_wav,
        output_mid=drums_midi_dir / "drums.mid",
    )
    print(f"[OK] drums MIDI: {drums_mid}")
    return drums_mid


def _collect_drum_candidates(root: Path) -> list[Path]:
    candidates: list[Path] = []
    for name in DRUM_FILENAMES:
        candidates.extend(root.rglob(name))
    return [p for p in candidates if p.is_file()]


def find_existing_drums_wav(input_audio: Path, work_dir: Path) -> Path:
    normalized_name = input_audio.name.lower()

    # direct drum file
    if input_audio.exists() and input_audio.is_file() and normalized_name in DRUM_FILENAMES:
        return input_audio

    # folder input: search inside that folder first
    if input_audio.exists() and input_audio.is_dir():
        inside = _collect_drum_candidates(input_audio)
        if inside:
            return max(inside, key=lambda p: p.stat().st_mtime)

    song_stem = input_audio.stem if input_audio.suffix else input_audio.name
    roots = [work_dir, Path.cwd()]

    candidates: list[Path] = []

    # common demucs structure: */<model>/<song_stem>/(drums.wav|drum.wav...)
    safe_song_stem = song_stem not in {"", ".", ".."} and ("/" not in song_stem and "\\" not in song_stem)
    if safe_song_stem:
        for root in roots:
            for name in DRUM_FILENAMES:
                candidates.extend(root.rglob(f"{song_stem}/{name}"))

    candidates = [p for p in candidates if p.is_file()]

    # fallback: any drum wav-like file under roots
    if not candidates:
        for root in roots:
            candidates.extend(_collect_drum_candidates(root))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        raise FileNotFoundError(
            "No drum wav found. Expected one of drums.wav/drum.wav/drum.wave under input folder, work-dir, or cwd."
        )

    return max(candidates, key=lambda p: p.stat().st_mtime)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Find existing drum wav file and convert it to MIDI.",
    )
    parser.add_argument(
        "input_audio",
        type=Path,
        help="Song filename, folder path, or direct drum wav path",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./drums_stage_output"),
        help="Working directory where existing separated files are searched",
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

        drums_wav = find_existing_drums_wav(
            input_audio=args.input_audio,
            work_dir=args.work_dir,
        )
        print(f"[INFO] reuse drum wav: {drums_wav}")

        drums_mid = process_drums(
            drums_wav=drums_wav,
            work_dir=args.work_dir,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] complete: {drums_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
