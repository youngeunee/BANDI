from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def run_command(command: list[str]) -> None:
    print(f"\n[RUN] {' '.join(command)}")
    try:
        subprocess.run(command, check=True)
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"명령 실행 실패: {' '.join(command)}") from exc


def ensure_exists(path: Path, desc: str) -> None:
    if not path.exists():
        raise FileNotFoundError(f"{desc} 파일/경로가 없습니다: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def separate_with_demucs(
    input_audio: Path,
    output_root: Path,
    model_name: str = "htdemucs_6s",
    device: str = "cpu",
) -> Path:
    ensure_exists(input_audio, "입력 오디오")
    ensure_dir(output_root)

    runner = Path(__file__).resolve().parent / "run_demucs_with_patch.py"
    cmd = [
        sys.executable,
        str(runner),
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
    ensure_exists(stem_dir, "Demucs 출력 stem 디렉토리")
    return stem_dir


def run_pipeline(
    input_audio: Path,
    work_dir: Path,
    demucs_model: str,
    device: str,
    *,
    with_score: bool = False,
    score_bpm: float | None = None,
    score_beat_division: int = 4,
    score_melody: str | None = None,
    score_guitar: str | None = "guitar",
    score_bpm_preprocess: str = "percussive_norm",
) -> None:
    ensure_exists(input_audio, "입력 오디오")
    ensure_dir(work_dir)

    separated_root = work_dir / "separated"

    print("\n=== 1) Demucs 분리 ===")
    stem_dir = separate_with_demucs(
        input_audio=input_audio,
        output_root=separated_root,
        model_name=demucs_model,
        device=device,
    )
    print(f"[OK] stem 폴더: {stem_dir}")

    vocals_wav = stem_dir / "vocals.wav"
    drums_wav = stem_dir / "drums.wav"
    bass_wav = stem_dir / "bass.wav"
    other_wav = stem_dir / "other.wav"
    guitar_wav = stem_dir / "guitar.wav"
    piano_wav = stem_dir / "piano.wav"

    ensure_exists(vocals_wav, "vocals.wav")
    ensure_exists(drums_wav, "drums.wav")
    ensure_exists(bass_wav, "bass.wav")
    ensure_exists(other_wav, "other.wav")

    print("\n=== 완료 ===")
    print(f"- Stem 폴더: {stem_dir}")
    print(f"- vocals: {vocals_wav}")
    print(f"- drums : {drums_wav}")
    print(f"- bass  : {bass_wav}")
    print(f"- other : {other_wav}")
    if guitar_wav.is_file():
        print(f"- guitar: {guitar_wav}")
    if piano_wav.is_file():
        print(f"- piano : {piano_wav}")

    if with_score:
        from bandi_score.pipeline import run_score_pipeline

        melody_src = None if (score_melody or "").lower() in {"none", "off", ""} else score_melody
        guitar_src = None if (score_guitar or "").lower() in {"none", "off", ""} else score_guitar
        print("\n=== 2) 스템 → 악보(MIDI / MusicXML) ===")
        result = run_score_pipeline(
            stem_dir,
            work_dir,
            tempo_bpm=score_bpm,
            beat_division=score_beat_division,
            melody_source=melody_src,
            guitar_source=guitar_src,
            bpm_preprocess=score_bpm_preprocess,
        )
        print("[OK] 악보 출력")
        for k, v in result.items():
            print(f"  - {k}: {v}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="BANDI PoC: audio -> stems")
    parser.add_argument("input_audio", type=Path, help="입력 오디오 파일 경로 (예: ./song.mp3)")
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./bandi_poc_output"),
        help="출력 작업 폴더",
    )
    parser.add_argument(
        "--demucs-model",
        type=str,
        default="htdemucs_6s",
        help="Demucs 모델명 (기본값: htdemucs_6s, 6스템: guitar·piano 등 추가)",
    )
    parser.add_argument(
        "--device",
        type=str,
        default="cpu",
        choices=["cpu", "cuda"],
        help="Demucs 실행 디바이스",
    )
    parser.add_argument(
        "--with-score",
        action="store_true",
        help="분리 후 드럼/멜로디 악보까지 생성",
    )
    parser.add_argument(
        "--score-bpm",
        type=float,
        default=None,
        help="악보 BPM 강제 (미지정 시 drums.wav 에서 자동 추정)",
    )
    parser.add_argument(
        "--score-beat-division",
        type=int,
        default=4,
        help="악보 양자화 격자 (4=16분음표)",
    )
    parser.add_argument(
        "--score-melody",
        type=str,
        default="none",
        choices=["vocals", "other", "guitar", "none"],
        help="선택: 멜로디 MIDI (--with-score 시, 기본 none)",
    )
    parser.add_argument(
        "--score-guitar",
        type=str,
        default="guitar",
        choices=["vocals", "other", "guitar", "none"],
        help="기타 MusicXML용 Basic Pitch 소스 (6스템 기본 guitar, 4스템만 있으면 other)",
    )
    parser.add_argument(
        "--score-bpm-preprocess",
        type=str,
        default="percussive_norm",
        metavar="MODE",
        help="자동 BPM 시 전처리: none|percussive|percussive_norm (기본 percussive_norm)",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    run_pipeline(
        input_audio=args.input_audio,
        work_dir=args.work_dir,
        demucs_model=args.demucs_model,
        device=args.device,
        with_score=args.with_score,
        score_bpm=args.score_bpm,
        score_beat_division=args.score_beat_division,
        score_melody=args.score_melody,
        score_guitar=args.score_guitar,
        score_bpm_preprocess=args.score_bpm_preprocess,
    )