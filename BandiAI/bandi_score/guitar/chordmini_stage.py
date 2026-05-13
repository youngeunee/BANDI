from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any, Dict, List

if __package__:
    from .chordmini_guitar.services.audio.chord_recognition_service import (
        ChordRecognitionService,
    )
else:
    import sys

    THIS_DIR = Path(__file__).resolve().parent
    if str(THIS_DIR) not in sys.path:
        sys.path.insert(0, str(THIS_DIR))
    from chordmini_guitar.services.audio.chord_recognition_service import (  # type: ignore
        ChordRecognitionService,
    )


def _ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def _parse_chord_label(chord: str) -> tuple[int | None, str]:
    label = (chord or "").strip()
    if not label or label.upper() == "N":
        return None, "N"

    root_map = {
        "C": 0,
        "C#": 1,
        "DB": 1,
        "D": 2,
        "D#": 3,
        "EB": 3,
        "E": 4,
        "F": 5,
        "F#": 6,
        "GB": 6,
        "G": 7,
        "G#": 8,
        "AB": 8,
        "A": 9,
        "A#": 10,
        "BB": 10,
        "B": 11,
    }

    slash_base = label.split("/", 1)[0]
    if ":" in slash_base:
        root_txt, qual = slash_base.split(":", 1)
    else:
        root_txt, qual = slash_base, "maj"

    root_txt = root_txt.strip().upper().replace("♯", "#").replace("♭", "B")
    root_pc = root_map.get(root_txt)
    if root_pc is None:
        return None, "N"

    q = qual.lower()
    if "min" in q or q.startswith("m"):
        quality = "min"
    elif "dim" in q:
        quality = "dim"
    elif "aug" in q:
        quality = "aug"
    elif "sus2" in q:
        quality = "sus2"
    elif "sus" in q:
        quality = "sus4"
    else:
        quality = "maj"
    return root_pc, quality


def _chord_to_pitches(root_pc: int, quality: str, base_octave: int = 4) -> List[int]:
    root = 12 * (base_octave + 1) + root_pc
    intervals = {
        "maj": [0, 4, 7],
        "min": [0, 3, 7],
        "dim": [0, 3, 6],
        "aug": [0, 4, 8],
        "sus2": [0, 2, 7],
        "sus4": [0, 5, 7],
    }.get(quality, [0, 4, 7])
    return [root + i for i in intervals]


def recognize_guitar_chords(
    audio_path: str | Path,
    detector: str = "auto",
    chord_dict: str | None = None,
    force: bool = False,
    use_spleeter: bool = False,
) -> Dict[str, Any]:
    audio_path = Path(audio_path).resolve()
    service = ChordRecognitionService()
    return service.recognize_chords(
        file_path=str(audio_path),
        detector=detector,
        chord_dict=chord_dict,
        force=force,
        use_spleeter=use_spleeter,
    )


def write_chords_to_midi(chords: List[Dict[str, Any]], output_mid: Path, bpm: float = 120.0) -> Path:
    try:
        import pretty_midi
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(f"Missing dependency: {missing}. Install with: pip install pretty_midi") from exc

    if bpm <= 0:
        raise ValueError("bpm must be a positive number")

    _ensure_dir(output_mid.parent)

    pm = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    inst = pretty_midi.Instrument(program=26, name="chordmini_guitar_chords")

    note_count = 0
    for c in chords:
        start = float(c.get("start", 0.0))
        end = float(c.get("end", start + 0.2))
        if end <= start:
            end = start + 0.2

        root_pc, quality = _parse_chord_label(str(c.get("chord", "N")))
        if root_pc is None:
            continue

        for pitch in _chord_to_pitches(root_pc, quality):
            inst.notes.append(
                pretty_midi.Note(
                    velocity=90,
                    pitch=int(pitch),
                    start=start,
                    end=end,
                )
            )
            note_count += 1

    pm.instruments.append(inst)
    pm.write(str(output_mid))
    print(f"[INFO] chord notes written: {note_count}")
    return output_mid


def process_guitar_chordmini(
    input_audio: Path,
    work_dir: Path,
    detector: str = "auto",
    chord_dict: str | None = None,
    force: bool = False,
    use_spleeter: bool = False,
    bpm: float = 120.0,
) -> tuple[Dict[str, Any], Path]:
    if bpm <= 0:
        raise ValueError("bpm must be a positive number")

    input_audio = input_audio.resolve()
    _ensure_dir(work_dir)
    song_name = input_audio.stem if input_audio.suffix else input_audio.name
    result = recognize_guitar_chords(
        audio_path=input_audio,
        detector=detector,
        chord_dict=chord_dict,
        force=force,
        use_spleeter=use_spleeter,
    )
    if not result.get("success"):
        raise RuntimeError(result.get("error", "Chord recognition failed"))

    out_mid = work_dir / song_name / "midi" / "guitar.mid"
    write_chords_to_midi(result.get("chords", []), out_mid, bpm=bpm)
    return result, out_mid


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ChordMini guitar chord extraction to MIDI.")
    parser.add_argument("input_audio", type=Path, help="Input audio path (mp3/wav/...)")
    parser.add_argument("--work-dir", type=Path, default=Path("./guitar_stage_output"))
    parser.add_argument("--detector", type=str, default="auto", choices=["auto", "chord-cnn-lstm", "btc-sl", "btc-pl"])
    parser.add_argument("--chord-dict", type=str, default=None)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--use-spleeter", action="store_true")
    parser.add_argument("--bpm", type=float, default=120.0, help="Tempo BPM used for the output MIDI")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        if not args.input_audio.exists():
            raise FileNotFoundError(f"Input audio not found: {args.input_audio}")

        result, out_mid = process_guitar_chordmini(
            input_audio=args.input_audio,
            work_dir=args.work_dir,
            detector=args.detector,
            chord_dict=args.chord_dict,
            force=args.force,
            use_spleeter=args.use_spleeter,
            bpm=args.bpm,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] model: {result.get('model_used')}")
    print(f"[OK] chords: {result.get('total_chords')}")
    print(f"[OK] midi: {out_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
