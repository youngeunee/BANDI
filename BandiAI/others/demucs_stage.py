from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


def run_command(command: list[str]) -> None:
    print(f"\n[RUN] {' '.join(command)}")
    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"Command failed: {' '.join(command)}") from exc


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} not found: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def separate_with_demucs(
    input_audio: Path,
    output_root: Path,
    model_name: str = "htdemucs",
    device: str = "cpu",
) -> Path:
    ensure_exists(input_audio, "input audio")
    ensure_dir(output_root)

    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "-n",
        model_name,
        "-o",
        str(output_root),
        "--device",
        device,
        str(input_audio),
    ]
    run_command(cmd)

    stem_dir = output_root / model_name / input_audio.stem
    ensure_exists(stem_dir, "Demucs stem directory")
    return stem_dir


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Split audio into 4 stems with Demucs (vocals/drums/bass/other).",
    )
    parser.add_argument("input_audio", type=Path, help="Path to input audio file")
    parser.add_argument(
        "--output-root",
        type=Path,
        default=Path("./separated"),
        help="Directory where separated stems will be stored",
    )
    parser.add_argument(
        "--model",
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
        elif key in {"model", "demucs_model"}:
            args.model = value
        elif key in {"output", "output_root"}:
            args.output_root = Path(value)
        else:
            raise ValueError(f"Unsupported key=value option: {key}")

    return args


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        stem_dir = separate_with_demucs(
            input_audio=args.input_audio,
            output_root=args.output_root,
            model_name=args.model,
            device=args.device,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] 4-stem output saved: {stem_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
