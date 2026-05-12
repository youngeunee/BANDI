"""그대에게 스템 → 드럼 + 멜로디 MIDI + 기타 MusicXML 일괄 생성.

전제:
  - ``drums.wav`` 필수.
  - Demucs 6스템(``htdemucs_6s``)이면 ``guitar.wav``에서 기타 악보(기본). 4스템만 있으면 ``--guitar-source other``.
  - 선택으로 ``--melody-source vocals`` 등을 주면 보컬 등 별도 ``*_basic_pitch.mid`` 를 추가로 낸다.
  - BPM 은 미지정 시 ``drums.wav`` 자동 추정; 고정하려면 ``--bpm`` 사용.

예:
  python run_geudaege_full_score.py --stem-dir path/to/htdemucs/그대에게
  python run_geudaege_full_score.py --stem-dir path/to/htdemucs/그대에게 --melody none
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _default_stem_candidates() -> list[Path]:
    return [
        _ROOT / "bandi_poc_output/separated/htdemucs/그대에게",
        _ROOT / "bandi_poc_output/separated/그대에게",
        _ROOT / "stems/그대에게",
    ]


def main() -> None:
    p = argparse.ArgumentParser(description="그대에게: 드럼·멜로디·기타 악보 생성")
    p.add_argument(
        "--stem-dir",
        type=Path,
        default=None,
        help="Demucs 출력 폴더 (그대에게/drums.wav 등). 미지정 시 기본 후보 경로를 순서대로 탐색",
    )
    p.add_argument(
        "--work-dir",
        type=Path,
        default=_ROOT / "bandi_poc_output",
        help="midi/, score/ 출력 루트",
    )
    p.add_argument(
        "--melody-source",
        default=None,
        help="선택: vocals|other → melody_midi 추가 (기본 none)",
    )
    p.add_argument(
        "--melody-backend",
        default="pyin",
        help="melody 전사 백엔드: pyin|basic_pitch (기본 pyin)",
    )
    p.add_argument(
        "--guitar-source",
        default="guitar",
        help="기타 MusicXML 소스: guitar|vocals|other|none (6스템 기본 guitar)",
    )
    p.add_argument("--beat-division", type=int, default=4)
    p.add_argument("--bpm", type=float, default=None, help="미지정 시 drums.wav 자동 추정")
    p.add_argument(
        "--drum-onset-backend",
        default=None,
        help="미지정 시 tuning 기본(librosa_split). run_drum_os_pipeline 과 같게 쓰려면 superflux_unified 등",
    )
    args = p.parse_args()

    from bandi_score.pipeline import run_score_pipeline

    if args.stem_dir is not None:
        stem = args.stem_dir.resolve()
    else:
        stem = next((c for c in _default_stem_candidates() if (c / "drums.wav").is_file()), None)
        if stem is None:
            print(
                "drums.wav 를 찾지 못했습니다. --stem-dir 로 스템 폴더를 지정하거나, "
                "다음 중 한 곳에 Demucs 결과를 두세요:",
                file=sys.stderr,
            )
            for c in _default_stem_candidates():
                print(f"  - {c}", file=sys.stderr)
            sys.exit(1)

    ms = (args.melody_source or "").strip().lower()
    melody = None if ms in {"", "none", "off"} else args.melody_source
    gs = (args.guitar_source or "").strip().lower()
    guitar = None if gs in {"", "none", "off"} else args.guitar_source

    result = run_score_pipeline(
        stem,
        args.work_dir.resolve(),
        tempo_bpm=args.bpm,
        beat_division=args.beat_division,
        melody_source=melody,
        melody_backend=args.melody_backend,
        guitar_source=guitar,
        drum_onset_backend=args.drum_onset_backend,
    )
    print("[OK] 그대에게 악보")
    for k, v in sorted(result.items()):
        print(f"  - {k}: {v}")


if __name__ == "__main__":
    main()
