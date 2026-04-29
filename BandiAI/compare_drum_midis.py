from __future__ import annotations

import argparse
from collections import Counter
from pathlib import Path

import mido


def count_drum_notes(mid_path: Path) -> dict[str, object]:
    mid = mido.MidiFile(str(mid_path))
    c: Counter[int] = Counter()
    total = 0
    for tr in mid.tracks:
        for msg in tr:
            if msg.type == "note_on" and msg.velocity > 0:
                total += 1
                c[int(msg.note)] += 1
    return {
        "total": total,
        "kick": c[35] + c[36],
        "sidestick": c[37],
        "snare": c[38] + c[40],
        "hihat": c[42] + c[44] + c[46],
        "ride_bell": c[53],
        "tom1": c[50],
        "tom2": c[47] + c[48],
        "tom3": c[41] + c[43] + c[45],
        "crash": c[49],
        "raw": dict(sorted(c.items())),
    }


def main() -> None:
    p = argparse.ArgumentParser(description="드럼 MIDI 카운트 비교")
    p.add_argument("answer_midi", type=Path)
    p.add_argument("pred_midi", type=Path)
    args = p.parse_args()

    ans = count_drum_notes(args.answer_midi)
    pred = count_drum_notes(args.pred_midi)

    print("[ANSWER]", ans)
    print("[PRED  ]", pred)
    print("\n[ratio pred/answer %]")
    keys = ["total", "kick", "sidestick", "snare", "hihat", "ride_bell", "tom1", "tom2", "tom3", "crash"]
    for k in keys:
        a = int(ans[k])  # type: ignore[arg-type]
        v = int(pred[k])  # type: ignore[arg-type]
        if a == 0:
            print(f"{k}: ans=0, pred={v}")
        else:
            print(f"{k}: {v}/{a} ({(v / a) * 100:.1f}%)")


if __name__ == "__main__":
    main()
