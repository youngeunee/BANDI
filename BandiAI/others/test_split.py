from __future__ import annotations

import argparse
from pathlib import Path

from demucs_stage import ensure_dir, ensure_exists, separate_with_demucs
from drums_stage import process_drums
from guitar_stage import process_guitar
from vocal_stage import process_vocal


def run_pipeline(
    input_audio: Path,
    work_dir: Path,
    demucs_model: str,
    device: str,
) -> None:
    ensure_exists(input_audio, "input audio")
    ensure_dir(work_dir)

    separated_root = work_dir / "separated"

    print("\n=== 1) Demucs separation ===")
    stem_dir = separate_with_demucs(
        input_audio=input_audio,
        output_root=separated_root,
        model_name=demucs_model,
        device=device,
    )
    print(f"[OK] stem dir: {stem_dir}")

    vocals_wav = stem_dir / "vocals.wav"
    drums_wav = stem_dir / "drums.wav"
    bass_wav = stem_dir / "bass.wav"
    other_wav = stem_dir / "other.wav"

    ensure_exists(vocals_wav, "vocals.wav")
    ensure_exists(drums_wav, "drums.wav")
    ensure_exists(bass_wav, "bass.wav")
    ensure_exists(other_wav, "other.wav")

    print("\n=== Stems ===")
    print(f"- stem dir: {stem_dir}")
    print(f"- vocals: {vocals_wav}")
    print(f"- drums : {drums_wav}")
    print(f"- bass  : {bass_wav}")
    print(f"- other : {other_wav}")

    print("\n=== 2) Vocal processing ===")
    vocal_crepe_mid = process_vocal(
        vocals_wav=vocals_wav,
        work_dir=work_dir,
        device=device,
    )
    print(f"[OK] vocal CREPE MIDI: {vocal_crepe_mid}")

    print("\n=== 3) Guitar processing ===")
    other_mid, chord_mid, lead_mid = process_guitar(
        other_wav=other_wav,
        work_dir=work_dir,
    )
    print(f"[OK] guitar source MIDI: {other_mid}")
    print(f"[OK] chord role MIDI  : {chord_mid}")
    print(f"[OK] lead role MIDI   : {lead_mid}")

    print("\n=== 4) Drum processing ===")
    process_drums(
        drums_wav=drums_wav,
        work_dir=work_dir,
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: audio -> stems")
    parser.add_argument("input_audio", type=Path, help="input audio path (e.g. ./song.mp3)")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./bandi_poc_output"),
        help="output working directory",
    )
    parser.add_argument(
        "--demucs-model",
        type=str,
        default="htdemucs",
        help="Demucs model name (default: htdemucs)",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="cpu",
        choices=["cpu", "cuda"],
        help="Demucs device",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    run_pipeline(
        input_audio=args.input_audio,
        work_dir=args.work_dir,
        demucs_model=args.demucs_model,
        device=args.device,
    )
