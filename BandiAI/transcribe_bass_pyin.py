from __future__ import annotations

import argparse
from pathlib import Path

import librosa
import numpy as np
import pretty_midi


DEFAULT_INPUT = Path("bandi_poc_output/separated/htdemucs/그대에게2/bass.wav")
DEFAULT_OUTPUT_DIR = Path("bandi_poc_output/midi")
DEFAULT_BPM = 125.0
DEFAULT_GRID = 16
DEFAULT_MIN_PITCH = 24
DEFAULT_MAX_PITCH = 64


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} does not exist: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def shift_notes_to_score_start(
    notes: list[pretty_midi.Note],
    score_start_time: float,
) -> list[pretty_midi.Note]:
    if score_start_time <= 0.0:
        return notes

    shifted: list[pretty_midi.Note] = []
    for note in notes:
        start = note.start - score_start_time
        end = note.end - score_start_time
        if end <= 0.0:
            continue
        shifted.append(
            pretty_midi.Note(
                velocity=note.velocity,
                pitch=note.pitch,
                start=max(0.0, start),
                end=end,
            )
        )
    return shifted


def hz_to_midi_pitch(freq: float) -> int:
    return int(round(69 + 12 * np.log2(freq / 440.0)))


def quantize_time(time_seconds: float, grid_seconds: float) -> float:
    return round(time_seconds / grid_seconds) * grid_seconds


def quantize_notes(
    notes: list[pretty_midi.Note],
    grid_seconds: float,
) -> list[pretty_midi.Note]:
    quantized_notes: list[pretty_midi.Note] = []
    for note in sorted(notes, key=lambda item: item.start):
        start = quantize_time(note.start, grid_seconds)
        end = quantize_time(note.end, grid_seconds)
        if end <= start:
            end = start + grid_seconds

        quantized_notes.append(
            pretty_midi.Note(
                velocity=note.velocity,
                pitch=note.pitch,
                start=start,
                end=end,
            )
        )

    return quantized_notes


def fill_short_rests_between_notes(
    notes: list[pretty_midi.Note],
    grid_seconds: float,
    max_fill_gap_grids: int,
) -> list[pretty_midi.Note]:
    if not notes:
        return notes

    sorted_notes = sorted(notes, key=lambda item: (item.start, item.end))
    normalized: list[pretty_midi.Note] = []

    for note in sorted_notes:
        start = note.start
        end = max(note.end, start + grid_seconds)

        if normalized and start < normalized[-1].end:
            normalized[-1].end = min(normalized[-1].end, start)
            if normalized[-1].end <= normalized[-1].start:
                normalized.pop()

        normalized.append(
            pretty_midi.Note(
                velocity=note.velocity,
                pitch=note.pitch,
                start=start,
                end=end,
            )
        )

    max_fill_gap = grid_seconds * max_fill_gap_grids
    for index, note in enumerate(normalized[:-1]):
        next_note = normalized[index + 1]
        gap = next_note.start - note.end
        if 0.0 < gap <= max_fill_gap:
            note.end = next_note.start
        elif note.end > next_note.start:
            note.end = next_note.start

    return [note for note in normalized if note.end > note.start]


def frames_to_notes(
    pitches: np.ndarray,
    voiced_flags: np.ndarray,
    voiced_probs: np.ndarray,
    energy_ratios: np.ndarray,
    times: np.ndarray,
    min_pitch: int,
    max_pitch: int,
    min_probability: float,
    min_energy_ratio: float,
    min_duration: float,
    velocity: int,
) -> list[pretty_midi.Note]:
    notes: list[pretty_midi.Note] = []
    current_pitch: int | None = None
    current_start: float | None = None
    last_time: float | None = None

    for freq, is_voiced, probability, energy_ratio, time in zip(
        pitches,
        voiced_flags,
        voiced_probs,
        energy_ratios,
        times,
    ):
        pitch: int | None = None
        if (
            is_voiced
            and not np.isnan(freq)
            and probability >= min_probability
            and energy_ratio >= min_energy_ratio
        ):
            candidate_pitch = hz_to_midi_pitch(float(freq))
            if min_pitch <= candidate_pitch <= max_pitch:
                pitch = candidate_pitch

        if pitch != current_pitch:
            if current_pitch is not None and current_start is not None and last_time is not None:
                duration = last_time - current_start
                if duration >= min_duration:
                    notes.append(
                        pretty_midi.Note(
                            velocity=velocity,
                            pitch=current_pitch,
                            start=current_start,
                            end=last_time,
                        )
                    )

            current_pitch = pitch
            current_start = float(time) if pitch is not None else None

        last_time = float(time)

    if current_pitch is not None and current_start is not None and last_time is not None:
        duration = last_time - current_start
        if duration >= min_duration:
            notes.append(
                pretty_midi.Note(
                    velocity=velocity,
                    pitch=current_pitch,
                    start=current_start,
                    end=last_time,
                )
            )

    return notes


def print_pyin_stats(
    pitches: np.ndarray,
    voiced_flags: np.ndarray,
    voiced_probs: np.ndarray,
    energy_ratios: np.ndarray,
    min_pitch: int,
    max_pitch: int,
    min_probability: float,
    min_energy_ratio: float,
) -> None:
    voiced_count = int(np.count_nonzero(voiced_flags))
    confident_count = 0
    in_range_count = 0
    energetic_count = int(np.count_nonzero(energy_ratios >= min_energy_ratio))

    for freq, is_voiced, probability, energy_ratio in zip(
        pitches,
        voiced_flags,
        voiced_probs,
        energy_ratios,
    ):
        if not is_voiced or np.isnan(freq):
            continue
        if probability >= min_probability and energy_ratio >= min_energy_ratio:
            confident_count += 1
            pitch = hz_to_midi_pitch(float(freq))
            if min_pitch <= pitch <= max_pitch:
                in_range_count += 1

    print(f"[INFO] pyin voiced frames: {voiced_count}/{len(pitches)}")
    print(f"[INFO] frames above energy ratio {min_energy_ratio}: {energetic_count}")
    print(f"[INFO] frames above probability {min_probability}: {confident_count}")
    print(f"[INFO] frames in bass pitch range: {in_range_count}")


def merge_short_gaps(
    notes: list[pretty_midi.Note],
    max_gap: float,
) -> list[pretty_midi.Note]:
    if not notes:
        return notes

    merged = [notes[0]]
    for note in notes[1:]:
        previous = merged[-1]
        gap = note.start - previous.end
        if note.pitch == previous.pitch and 0.0 <= gap <= max_gap:
            previous.end = note.end
        else:
            merged.append(note)

    return merged


def detect_attack_times(
    y: np.ndarray,
    sr: int,
    hop_length: int,
    min_interval: float,
    delta: float,
) -> np.ndarray:
    attack_times = librosa.onset.onset_detect(
        y=y,
        sr=sr,
        hop_length=hop_length,
        units="time",
        backtrack=True,
        delta=delta,
    )
    if len(attack_times) == 0:
        return attack_times

    filtered = [float(attack_times[0])]
    for attack_time in attack_times[1:]:
        attack_time = float(attack_time)
        if attack_time - filtered[-1] >= min_interval:
            filtered.append(attack_time)

    return np.array(filtered)


def split_sustained_notes_by_attacks(
    notes: list[pretty_midi.Note],
    attack_times: np.ndarray,
    min_note_duration: float,
    min_split_duration: float,
) -> list[pretty_midi.Note]:
    if not notes or len(attack_times) == 0:
        return notes

    split_notes: list[pretty_midi.Note] = []
    for note in notes:
        if note.end - note.start < min_split_duration:
            split_notes.append(note)
            continue

        internal_attacks = [
            float(attack_time)
            for attack_time in attack_times
            if note.start + min_note_duration <= attack_time <= note.end - min_note_duration
        ]
        if not internal_attacks:
            split_notes.append(note)
            continue

        boundaries = [note.start]
        for attack_time in internal_attacks:
            if attack_time - boundaries[-1] >= min_note_duration:
                boundaries.append(attack_time)
        boundaries.append(note.end)

        for start, end in zip(boundaries, boundaries[1:]):
            if end - start < min_note_duration:
                continue
            split_notes.append(
                pretty_midi.Note(
                    velocity=note.velocity,
                    pitch=note.pitch,
                    start=start,
                    end=end,
                )
            )

    return split_notes


def smooth_single_frame_jumps(
    notes: list[pretty_midi.Note],
    max_jump: int,
    short_jump_duration: float,
) -> list[pretty_midi.Note]:
    smoothed: list[pretty_midi.Note] = []
    for index, note in enumerate(notes):
        previous_note = smoothed[-1] if smoothed else None
        next_note = notes[index + 1] if index + 1 < len(notes) else None
        duration = note.end - note.start

        if previous_note is not None and next_note is not None:
            if (
                duration <= short_jump_duration
                and abs(note.pitch - previous_note.pitch) > max_jump
                and abs(note.pitch - next_note.pitch) > max_jump
            ):
                continue

        smoothed.append(note)

    return smoothed


def transcribe_bass_with_pyin(
    input_wav: Path,
    output_midi: Path,
    bpm: float,
    grid: int,
    min_pitch: int,
    max_pitch: int,
    min_probability: float,
    min_energy_ratio: float,
    min_duration: float,
    merge_gap: float,
    velocity: int,
    max_jump: int,
    short_jump_duration: float,
    frame_length: int,
    hop_length: int,
    split_attacks: bool,
    attack_delta: float,
    fill_rest_grids: int,
    score_start_time: float,
    quantize: bool = True,
) -> None:
    ensure_exists(input_wav, "Input bass wav")
    ensure_dir(output_midi.parent)

    y, sr = librosa.load(input_wav, sr=None, mono=True)
    fmin = librosa.midi_to_hz(min_pitch)
    fmax = librosa.midi_to_hz(max_pitch)

    print(f"[RUN] pyin: {input_wav} -> {output_midi}")
    pitches, voiced_flags, voiced_probs = librosa.pyin(
        y,
        fmin=fmin,
        fmax=fmax,
        sr=sr,
        frame_length=frame_length,
        hop_length=hop_length,
    )
    times = librosa.times_like(pitches, sr=sr, hop_length=hop_length)
    rms = librosa.feature.rms(
        y=y,
        frame_length=frame_length,
        hop_length=hop_length,
    )[0]
    if len(rms) < len(pitches):
        rms = np.pad(rms, (0, len(pitches) - len(rms)))
    rms = rms[: len(pitches)]
    max_rms = float(np.max(rms)) if len(rms) else 0.0
    energy_ratios = rms / max_rms if max_rms > 0.0 else np.zeros_like(rms)

    print_pyin_stats(
        pitches=pitches,
        voiced_flags=voiced_flags,
        voiced_probs=voiced_probs,
        energy_ratios=energy_ratios,
        min_pitch=min_pitch,
        max_pitch=max_pitch,
        min_probability=min_probability,
        min_energy_ratio=min_energy_ratio,
    )

    notes = frames_to_notes(
        pitches=pitches,
        voiced_flags=voiced_flags,
        voiced_probs=voiced_probs,
        energy_ratios=energy_ratios,
        times=times,
        min_pitch=min_pitch,
        max_pitch=max_pitch,
        min_probability=min_probability,
        min_energy_ratio=min_energy_ratio,
        min_duration=min_duration,
        velocity=velocity,
    )
    notes = merge_short_gaps(notes, max_gap=merge_gap)

    if split_attacks:
        sixteenth_seconds = (60.0 / bpm) / 4.0
        eighth_seconds = (60.0 / bpm) / 2.0
        attack_times = detect_attack_times(
            y=y,
            sr=sr,
            hop_length=hop_length,
            min_interval=sixteenth_seconds * 0.75,
            delta=attack_delta,
        )
        notes = split_sustained_notes_by_attacks(
            notes=notes,
            attack_times=attack_times,
            min_note_duration=sixteenth_seconds * 0.5,
            min_split_duration=eighth_seconds * 1.25,
        )
        print(f"[INFO] attack split points: {len(attack_times)}")

    notes = smooth_single_frame_jumps(
        notes,
        max_jump=max_jump,
        short_jump_duration=short_jump_duration,
    )
    notes = shift_notes_to_score_start(
        notes=notes,
        score_start_time=score_start_time,
    )
    if quantize:
        grid_seconds = (60.0 / bpm) * 4.0 / grid
        notes = quantize_notes(notes, grid_seconds=grid_seconds)
        notes = fill_short_rests_between_notes(
            notes,
            grid_seconds=grid_seconds,
            max_fill_gap_grids=fill_rest_grids,
        )

    midi = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    bass_program = pretty_midi.instrument_name_to_program("Electric Bass (finger)")
    bass = pretty_midi.Instrument(program=bass_program, is_drum=False, name="Bass")
    bass.notes = notes
    midi.instruments.append(bass)
    midi.write(str(output_midi))

    print(f"[OK] pyin MIDI: {output_midi}")
    print(f"[INFO] notes: {len(notes)}")
    print(f"[INFO] score start shift: {score_start_time:.6f}s")
    print(f"[INFO] quantize: {int(bool(quantize))}")


def postprocess_quantized_bass_midi(
    input_midi: Path,
    output_midi: Path | None = None,
    *,
    bpm: float,
    grid: int = DEFAULT_GRID,
    fill_rest_grids: int = 1,
) -> Path:
    input_midi = Path(input_midi)
    output_midi = Path(output_midi) if output_midi is not None else input_midi
    ensure_exists(input_midi, "Input bass MIDI")
    ensure_dir(output_midi.parent)

    midi = pretty_midi.PrettyMIDI(str(input_midi))
    grid_seconds = (60.0 / float(bpm)) * 4.0 / int(grid)
    for inst in midi.instruments:
        if inst.is_drum:
            continue
        inst.notes = fill_short_rests_between_notes(
            sorted(inst.notes, key=lambda note: (note.start, note.end, note.pitch)),
            grid_seconds=grid_seconds,
            max_fill_gap_grids=fill_rest_grids,
        )
    midi.write(str(output_midi))
    return output_midi


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: bass wav -> bass MIDI with pyin")
    parser.add_argument(
        "input_wav",
        type=Path,
        nargs="?",
        help="Input bass wav path, for example bandi_poc_output/separated/htdemucs/happy/bass.wav.",
    )
    parser.add_argument(
        "--input",
        dest="input_option",
        type=Path,
        default=DEFAULT_INPUT,
        help=f"Input bass wav path. Used when positional input_wav is omitted. Default: {DEFAULT_INPUT}",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"Directory for generated MIDI files. Default: {DEFAULT_OUTPUT_DIR}",
    )
    parser.add_argument(
        "--song-name",
        type=str,
        default=None,
        help="Output file prefix. Default: inferred from the parent folder of input wav.",
    )
    parser.add_argument("--bpm", type=float, default=None)
    parser.add_argument(
        "--score-start-time",
        type=float,
        default=0.0,
        help="Score start time in seconds to subtract from detected notes. Default: 0.",
    )
    parser.add_argument("--grid", type=int, default=DEFAULT_GRID, choices=[4, 8, 16, 32])
    parser.add_argument("--min-pitch", type=int, default=DEFAULT_MIN_PITCH)
    parser.add_argument("--max-pitch", type=int, default=DEFAULT_MAX_PITCH)
    parser.add_argument(
        "--min-probability",
        type=float,
        default=0.15,
        help="Lowest pyin voiced probability to keep. Default: 0.15.",
    )
    parser.add_argument(
        "--min-energy-ratio",
        type=float,
        default=0.08,
        help="Lowest frame RMS energy ratio to keep. Default: 0.08.",
    )
    parser.add_argument(
        "--min-duration",
        type=float,
        default=0.04,
        help="Shortest note duration to keep, in seconds. Default: 0.04.",
    )
    parser.add_argument(
        "--merge-gap",
        type=float,
        default=0.12,
        help="Merge same-pitch notes separated by this gap or less. Default: 0.12.",
    )
    parser.add_argument(
        "--velocity",
        type=int,
        default=90,
        help="Fixed MIDI velocity for pyin notes. Default: 90.",
    )
    parser.add_argument(
        "--max-jump",
        type=int,
        default=12,
        help="Large short pitch jumps above this semitone distance can be removed. Default: 12.",
    )
    parser.add_argument(
        "--short-jump-duration",
        type=float,
        default=0.20,
        help="Short large jumps at or below this duration are removed. Default: 0.20.",
    )
    parser.add_argument(
        "--frame-length",
        type=int,
        default=4096,
        help="pyin frame length. Larger can help low bass pitch detection. Default: 4096.",
    )
    parser.add_argument(
        "--hop-length",
        type=int,
        default=256,
        help="pyin hop length. Smaller gives denser pitch tracking. Default: 256.",
    )
    parser.add_argument(
        "--no-split-attacks",
        action="store_true",
        help="Disable splitting long sustained notes by detected bass attacks.",
    )
    parser.add_argument(
        "--attack-delta",
        type=float,
        default=0.07,
        help="Onset detector threshold used only for splitting sustained notes. Default: 0.07.",
    )
    parser.add_argument(
        "--fill-rest-grids",
        type=int,
        default=1,
        help="Fill rests up to this many quantize grid units by extending the previous note. Default: 1.",
    )
    parser.add_argument(
        "--no-quantize",
        action="store_true",
        help="Keep pyin note timings in audio seconds instead of snapping to the score grid.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    input_wav = args.input_wav or args.input_option
    song_name = args.song_name or input_wav.parent.name
    output_midi = args.output_dir / f"{song_name}_bass_pyin_clean.mid"
    bpm = args.bpm or DEFAULT_BPM

    transcribe_bass_with_pyin(
        input_wav=input_wav,
        output_midi=output_midi,
        bpm=bpm,
        grid=args.grid,
        min_pitch=args.min_pitch,
        max_pitch=args.max_pitch,
        min_probability=args.min_probability,
        min_energy_ratio=args.min_energy_ratio,
        min_duration=args.min_duration,
        merge_gap=args.merge_gap,
        velocity=args.velocity,
        max_jump=args.max_jump,
        short_jump_duration=args.short_jump_duration,
        frame_length=args.frame_length,
        hop_length=args.hop_length,
        split_attacks=not args.no_split_attacks,
        attack_delta=args.attack_delta,
        fill_rest_grids=args.fill_rest_grids,
        score_start_time=args.score_start_time,
        quantize=not args.no_quantize,
    )


if __name__ == "__main__":
    main()
