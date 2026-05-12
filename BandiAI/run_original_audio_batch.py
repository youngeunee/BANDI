"""original/audio 아래 오디오마다 Demucs 6스템 + 악보 파이프라인 일괄 실행."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
_AUDIO = _ROOT / "original" / "audio"
_WORK = _ROOT / "bandi_poc_output"


def main() -> None:
    exts = {".mp3", ".wav", ".flac", ".m4a", ".ogg"}
    files = sorted(
        p for p in _AUDIO.iterdir() if p.is_file() and p.suffix.lower() in exts
    )
    if not files:
        print(f"오디오 없음: {_AUDIO}", file=sys.stderr)
        sys.exit(1)
    device = "cuda" if "--cpu" not in sys.argv else "cpu"
    for p in files:
        cmd = [
            sys.executable,
            str(_ROOT / "separate_stems.py"),
            str(p.resolve()),
            "--work-dir",
            str(_WORK),
            "--demucs-model",
            "htdemucs_6s",
            "--device",
            device,
            "--with-score",
        ]
        print(f"\n{'='*60}\n>>> {p.name}\n{'='*60}")
        subprocess.run(cmd, check=True, cwd=str(_ROOT))
    print("\n[OK] 전체 완료:", len(files), "곡")


if __name__ == "__main__":
    main()
