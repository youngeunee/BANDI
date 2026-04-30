from __future__ import annotations

import argparse
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from bandi_score.melody.transcriber import (
    extract_bass_midi_basic_pitch,
    postprocess_bass_midi,
)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="bass.wav → librosa(HPSS+저역 최강선) 전처리 → Basic Pitch MIDI",
    )
    p.add_argument(
        "bass_wav",
        type=Path,
        help="베이스 스템 WAV (예: .../htdemucs/항복/bass.wav)",
    )
    p.add_argument(
        "-o",
        "--out-midi",
        type=Path,
        default=None,
        help="출력 MIDI (기본: bandi_poc_output/midi/<스템폴더이름>_bass_basic_pitch.mid)",
    )
    p.add_argument(
        "--preprocessed-wav",
        type=Path,
        default=None,
        help="전처리 WAV 저장 경로 (기본: midi 폴더에 <out_stem>_librosa_main.wav)",
    )
    p.add_argument(
        "--max-pitch",
        type=int,
        default=55,
        help="후보정 시 남길 최대 MIDI pitch (기본 55=G3)",
    )
    p.add_argument(
        "--beat-division",
        type=int,
        default=2,
        help="후보정 양자화 분할 (기본 2=8분음표, 4=16분음표)",
    )
    return p.parse_args()


def main() -> None:
    args = parse_args()
    wav = args.bass_wav.resolve()
    if not wav.is_file():
        raise SystemExit(f"파일 없음: {wav}")

    if args.out_midi is not None:
        out_mid = args.out_midi.resolve()
    else:
        stem_name = wav.parent.name
        out_mid = _ROOT / "bandi_poc_output" / "midi" / f"{stem_name}_bass_basic_pitch.mid"

    extract_bass_midi_basic_pitch(
        wav,
        out_mid,
        preprocessed_wav=args.preprocessed_wav.resolve() if args.preprocessed_wav else None,
    )
    postprocess_bass_midi(
        out_mid,
        out_mid,
        max_pitch=args.max_pitch,
        beat_division=args.beat_division,
    )
    prep = (
        args.preprocessed_wav.resolve()
        if args.preprocessed_wav
        else out_mid.parent / f"{out_mid.stem}_librosa_main.wav"
    )
    print(f"[OK] MIDI: {out_mid}")
    print(f"[OK] prep WAV: {prep}")


if __name__ == "__main__":
    main()
