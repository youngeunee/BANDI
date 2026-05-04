"""드럼 MusicXML 일괄 작업 (단일 진입점).

완성본 파일명 규칙: `제목_최종_악기.musicxml` (예: happy_최종_drums.musicxml).

- `--stems-root`: Demucs 출력에서 `drums.wav` 로 전사 (`run_score_pipeline`, 멜로디 끔).
- `--from-existing-xml`: `score/` 아래 `*_최종_drums.musicxml` 존재 여부만 확인한다.

둘 중 **하나 이상** 지정. 둘 다 주면 스템 전사 후 기존 XML 정리 순으로 실행한다.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _resolve_stem_dir(stems_root: Path, track_folder: str) -> Path | None:
    """Demucs 출력: stems_root/htdemucs/<name> 또는 stems_root/<name>."""
    for rel in (
        Path("htdemucs") / track_folder,
        Path(track_folder),
    ):
        d = stems_root / rel
        if (d / "drums.wav").is_file():
            return d
    return None


def run_from_stems(*, stems_root: Path, work_dir: Path, tracks: list[str], beat_division: int) -> None:
    from bandi_score.pipeline import run_score_pipeline

    stems_root = stems_root.resolve()
    work_dir = work_dir.resolve()
    for name in tracks:
        stem_dir = _resolve_stem_dir(stems_root, name)
        if stem_dir is None:
            raise FileNotFoundError(
                f"drums.wav 없음: {stems_root}/htdemucs/{name} 또는 {stems_root}/{name}"
            )
        print(f"[pipeline] {stem_dir}")
        run_score_pipeline(
            stem_dir,
            work_dir,
            melody_source="none",
            beat_division=beat_division,
        )


def run_from_existing_xml(*, work_dir: Path) -> None:
    work_dir = work_dir.resolve()
    score_dir = work_dir / "score"
    # (표시용 이름, 존재 확인용 최종/원본 xml, 표준 musicxml 복사 소스; None 이면 복사만 생략)
    rows: list[tuple[str, Path]] = [
        ("그대에게", score_dir / "그대에게_최종_drums.musicxml"),
        ("happy", score_dir / "happy_최종_drums.musicxml"),
        ("항복", score_dir / "항복_최종_drums.musicxml"),
    ]
    for label, xml_src in rows:
        if not xml_src.is_file():
            raise FileNotFoundError(f"{label}: 없음 {xml_src}")
        print(f"[ok] {label}: {xml_src.name}")


def main() -> None:
    p = argparse.ArgumentParser(description="드럼 MusicXML: 스템 전사 / 기존 XML 정리")
    p.add_argument(
        "--stems-root",
        type=Path,
        default=None,
        help="Demucs 스템 상위 폴더 (예: .../work/separated). 지정 시 drums.wav 로 전사.",
    )
    p.add_argument(
        "--work-dir",
        type=Path,
        default=_ROOT / "bandi_poc_output",
        help="파이프라인 작업 폴더 (midi/, score/)",
    )
    p.add_argument("--beat-division", type=int, default=4)
    p.add_argument(
        "--tracks",
        nargs="*",
        default=["그대에게", "happy", "항복"],
        help="--stems-root 사용 시 처리할 스템 폴더 이름 목록",
    )
    p.add_argument(
        "--from-existing-xml",
        action="store_true",
        help="score/ 기존 MusicXML 확인 + 그대에게 표준명 복제",
    )
    args = p.parse_args()

    if args.stems_root is None and not args.from_existing_xml:
        p.error("--stems-root 또는 --from-existing-xml 중 하나 이상을 지정하세요.")

    if args.stems_root is not None:
        run_from_stems(
            stems_root=args.stems_root,
            work_dir=args.work_dir,
            tracks=list(args.tracks),
            beat_division=args.beat_division,
        )
        print("[pipeline] stems done for", list(args.tracks))

    if args.from_existing_xml:
        run_from_existing_xml(work_dir=args.work_dir)


if __name__ == "__main__":
    main()
