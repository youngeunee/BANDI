from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path


def run_command(command: list[str]) -> None:
    print(f"\n[RUN] {' '.join(command)}")
    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"명령 실행 실패: {' '.join(command)}") from exc


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} 파일/폴더를 찾을 수 없습니다: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def separate_with_demucs(
    input_audio: Path,
    output_root: Path,
    model_name: str = "htdemucs",
    device: str = "cpu",
) -> Path:
    ensure_exists(input_audio, "입력 오디오")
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
    ensure_exists(stem_dir, "Demucs 분리 결과 stem 폴더")
    return stem_dir


def run_pipeline(
    input_audio: Path,
    work_dir: Path,
    demucs_model: str,
    device: str,
) -> None:
    ensure_exists(input_audio, "입력 오디오")
    ensure_dir(work_dir)

    separated_root = work_dir / "_demucs_separated"

    print("\n=== 1) Demucs 분리 ===")
    stem_dir = separate_with_demucs(
        input_audio=input_audio,
        output_root=separated_root,
        model_name=demucs_model,
        device=device,
    )
    print(f"[OK] stem 경로: {stem_dir}")

    song_title = input_audio.stem
    result_dir = work_dir / song_title
    ensure_dir(result_dir)

    part_map = {
        "vocals": "vocal",
        "drums": "drums",
        "bass": "bass",
        "other": "other",
    }

    exported: dict[str, Path] = {}
    for demucs_part, output_part in part_map.items():
        src = stem_dir / f"{demucs_part}.wav"
        ensure_exists(src, f"{demucs_part}.wav")
        dst = result_dir / f"{song_title}_{output_part}.wav"
        shutil.copy2(src, dst)
        exported[output_part] = dst

    print("\n=== 결과 ===")
    print(f"- Demucs stem 폴더: {stem_dir}")
    print(f"- 결과 폴더: {result_dir}")
    print(f"- vocal : {exported['vocal']}")
    print(f"- drums : {exported['drums']}")
    print(f"- bass  : {exported['bass']}")
    print(f"- other : {exported['other']}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: audio -> stems")
    parser.add_argument("input_audio", type=Path, help="입력 오디오 파일 경로 (예: ./song.mp3)")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./result"),
        help="작업/결과 루트 폴더 (기본값: ./result)",
    )
    parser.add_argument(
        "--demucs-model",
        type=str,
        default="htdemucs",
        help="Demucs 모델명 (기본값: htdemucs)",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="cpu",
        choices=["cpu", "cuda"],
        help="Demucs 실행 디바이스",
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
