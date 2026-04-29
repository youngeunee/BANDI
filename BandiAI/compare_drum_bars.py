from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path

import mido


def build_bar_counts(mid_path: Path, beats_per_bar: int = 4) -> tuple[dict[int, Counter[str]], int]:
    mid = mido.MidiFile(str(mid_path))
    ticks_per_beat = int(mid.ticks_per_beat)
    ticks_per_bar = ticks_per_beat * beats_per_bar
    counts: dict[int, Counter[str]] = defaultdict(Counter)

    for tr in mid.tracks:
        abs_tick = 0
        for msg in tr:
            abs_tick += int(msg.time)
            if msg.type != "note_on" or msg.velocity <= 0:
                continue
            bar = int(abs_tick // ticks_per_bar) + 1
            note = int(msg.note)
            if note in (35, 36):
                counts[bar]["kick"] += 1
            elif note == 37:
                counts[bar]["sidestick"] += 1
            elif note in (38, 40):
                counts[bar]["snare"] += 1
            elif note in (42, 44, 46):
                counts[bar]["hihat"] += 1
            elif note == 53:
                counts[bar]["ride_bell"] += 1
            elif note == 50:
                counts[bar]["tom1"] += 1
            elif note in (47, 48):
                counts[bar]["tom2"] += 1
            elif note in (41, 43, 45):
                counts[bar]["tom3"] += 1
            elif note == 49:
                counts[bar]["crash"] += 1
    max_bar = max(counts.keys(), default=0)
    return counts, max_bar


def main() -> None:
    p = argparse.ArgumentParser(description="마디 단위 드럼 MIDI 비교")
    p.add_argument("answer_midi", type=Path)
    p.add_argument("pred_midi", type=Path)
    p.add_argument("--head", type=int, default=30, help="출력할 마디 수")
    args = p.parse_args()

    ans, max_a = build_bar_counts(args.answer_midi)
    pred, max_p = build_bar_counts(args.pred_midi)
    max_bar = max(max_a, max_p)
    keys = ("hihat", "ride_bell", "snare", "sidestick", "kick", "tom1", "tom2", "tom3", "crash")

    print("[BAR-BY-BAR DIFF] bar: ans -> pred (delta)")
    shown = 0
    for bar in range(1, max_bar + 1):
        a = ans.get(bar, Counter())
        r = pred.get(bar, Counter())
        if all(a.get(k, 0) == r.get(k, 0) for k in keys):
            continue
        parts = []
        for k in keys:
            av = a.get(k, 0)
            rv = r.get(k, 0)
            dv = rv - av
            parts.append(f"{k} {av}->{rv} ({dv:+d})")
        print(f"bar {bar:03d}: " + ", ".join(parts))
        shown += 1
        if shown >= args.head:
            break

    print("\n[SUMMARY ABS ERROR]")
    for k in keys:
        err = 0
        for bar in range(1, max_bar + 1):
            err += abs(pred.get(bar, Counter()).get(k, 0) - ans.get(bar, Counter()).get(k, 0))
        print(f"{k}: {err}")


if __name__ == "__main__":
    main()
