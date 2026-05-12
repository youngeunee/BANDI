"""드럼 전용 오픈소스 스타일 전사 파이프라인 (GPU 불필요).

기본 온셋: SuperFlux 계열 통합 픽 + 대역 에너지로 악기 분류.
선택: madmom CNN 온셋 (설치된 환경에서만; Windows pip 빌드가 어려울 수 있음).

예:
  python run_drum_os_pipeline.py --stems-root bandi_poc_output/separated --tracks 그대에게
  python run_drum_os_pipeline.py --drums-wav path/to/drums.wav --stem-name 그대에게 --work-dir bandi_poc_output
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def main() -> None:
    p = argparse.ArgumentParser(description="드럼 OS 전사 파이프라인 (통합 온셋)")
    p.add_argument(
        "--stems-root",
        type=Path,
        default=None,
        help="Demucs 출력 상위 경로 (htdemucs/<이름>/drums.wav)",
    )
    p.add_argument("--tracks", nargs="*", default=["그대에게"], help="스템 폴더 이름들")
    p.add_argument(
        "--drums-wav",
        type=Path,
        default=None,
        help="단일 drums.wav (지정 시 --stems-root 보다 우선)",
    )
    p.add_argument("--stem-name", type=str, default=None, help="튜닝/정답 MXL 매칭명 (기본: wav 부모 폴더명)")
    p.add_argument("--work-dir", type=Path, default=_ROOT / "bandi_poc_output")
    p.add_argument("--beat-division", type=int, default=4)
    p.add_argument(
        "--onset-backend",
        default="superflux_unified",
        choices=("superflux_unified", "madmom_unified"),
        help="madmom_unified 은 madmom 패키지 필요",
    )
    p.add_argument("--bpm", type=float, default=None, help="BPM 강제 (미지정 시 presets / 추정)")
    args = p.parse_args()

    from bandi_score.drums.tuning import drum_reference_mxl_path
    from bandi_score.pipeline import run_score_pipeline

    work_dir = args.work_dir.resolve()
    stem_dir: Path

    if args.drums_wav is not None:
        wav = args.drums_wav.resolve()
        if not wav.is_file():
            raise FileNotFoundError(wav)
        stem_dir = wav.parent
        stem_key = args.stem_name or stem_dir.name
    elif args.stems_root is not None:
        stems_root = args.stems_root.resolve()
        name = args.tracks[0]
        for rel in (Path("htdemucs") / name, Path(name)):
            d = stems_root / rel
            if (d / "drums.wav").is_file():
                stem_dir = d
                stem_key = name
                break
        else:
            raise FileNotFoundError(f"drums.wav 없음 under {stems_root} for {name}")
        if len(args.tracks) > 1:
            print("[warn] --drums-wav 없이 여러 --tracks 는 첫 곡만 처리합니다.", file=sys.stderr)
    else:
        p.error("--stems-root 또는 --drums-wav 중 하나를 지정하세요.")

    _repo_root = Path(__file__).resolve().parent
    ref = drum_reference_mxl_path(stem_key, repo_root=_repo_root)
    print(f"[drum-os] stem={stem_key!r} onset={args.onset_backend!r} ref_mxl={ref}")

    run_score_pipeline(
        stem_dir,
        work_dir,
        melody_source="none",
        beat_division=args.beat_division,
        tempo_bpm=args.bpm,
        drum_onset_backend=args.onset_backend,
    )
    print("[drum-os] done")


if __name__ == "__main__":
    main()
