"""
Measure-by-measure MIDI comparison for 그대에게.
Usage: python compare_midi_gde.py [--midi PATH]
"""
from __future__ import annotations
import argparse
import pretty_midi
import numpy as np
from pathlib import Path

ANSWER_MID = Path("vocal_stage_output/midi/vocal/그대에게_answer.mid")
DETECTED_MID = Path("vocal_stage_output/midi/vocal/그대에게/vocal_melody.mid")

BPM           = 160.0
BEATS_PER_BAR = 4
OFFSET        = 7.687   # detected notes start this many seconds later than answer


def notes_in_bar(notes, bar_start_sec, bar_end_sec):
    return [n for n in notes if bar_start_sec <= n.start < bar_end_sec]


def pitch_classes(notes):
    return set(n.pitch % 12 for n in notes)


def pitch_class_overlap(a_notes, b_notes):
    if not a_notes and not b_notes:
        return 1.0
    a_pcs = pitch_classes(a_notes)
    b_pcs = pitch_classes(b_notes)
    if not a_pcs and not b_pcs:
        return 1.0
    if not a_pcs or not b_pcs:
        return 0.0
    return len(a_pcs & b_pcs) / len(a_pcs | b_pcs)


NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']

def pc_str(notes):
    if not notes:
        return "(없음)"
    pcs = sorted(set(n.pitch % 12 for n in notes))
    return " ".join(NOTE_NAMES[pc] for pc in pcs)


def bar_index_to_time(bar_idx, bpm=BPM, beats_per_bar=BEATS_PER_BAR):
    beat_sec = 60.0 / bpm
    return bar_idx * beats_per_bar * beat_sec, (bar_idx + 1) * beats_per_bar * beat_sec


class FakeNote:
    def __init__(self, n, shift):
        self.pitch = n.pitch
        self.start = n.start - shift
        self.end   = n.end - shift
        self.velocity = n.velocity


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--midi", type=Path, default=DETECTED_MID)
    args = parser.parse_args()

    ans_pm  = pretty_midi.PrettyMIDI(str(ANSWER_MID))
    det_pm  = pretty_midi.PrettyMIDI(str(args.midi))

    ans_notes = ans_pm.instruments[0].notes
    det_notes = det_pm.instruments[0].notes

    det_shifted = [FakeNote(n, OFFSET) for n in det_notes]

    ans_end   = max(n.end for n in ans_notes)
    det_end   = max(n.start - OFFSET for n in det_notes)
    total_sec = max(ans_end, det_end)
    bar_sec   = (60.0 / BPM) * BEATS_PER_BAR
    n_bars    = int(np.ceil(total_sec / bar_sec))

    print(f"Answer: {len(ans_notes)} notes,  detected: {len(det_notes)} notes")
    print(f"BPM={BPM}, bar={bar_sec:.3f}s, OFFSET={OFFSET}s, total {n_bars} bars\n")
    print(f"{'Bar':>4}  {'Start':>6}  {'Answer pcs':<22}  {'Det pcs':<22}  {'Score':>6}  {'Status'}")
    print("-" * 85)

    ok_bars = total_bars = 0

    for bar in range(n_bars):
        bs, be = bar_index_to_time(bar)
        a_notes = notes_in_bar(ans_notes, bs, be)
        p_notes = notes_in_bar(det_shifted, bs, be)

        if not a_notes and not p_notes:
            continue
        total_bars += 1

        score = pitch_class_overlap(a_notes, p_notes)
        status = "OK" if score >= 0.7 else "X "
        if score >= 0.7:
            ok_bars += 1

        print(f"{bar+1:>4}  {bs:>6.2f}s  {pc_str(a_notes):<22}  {pc_str(p_notes):<22}  {score:>6.2f}  {status}")

    print("-" * 85)
    print(f"\n총 {total_bars}마디 중 {ok_bars}마디 ≥70% 일치 ({100*ok_bars/total_bars:.1f}%)\n")

    gap_bars  = [bar+1 for bar in range(n_bars)
                 if not notes_in_bar(ans_notes, *bar_index_to_time(bar))
                 and notes_in_bar(det_shifted, *bar_index_to_time(bar))]
    miss_bars = [bar+1 for bar in range(n_bars)
                 if notes_in_bar(ans_notes, *bar_index_to_time(bar))
                 and not notes_in_bar(det_shifted, *bar_index_to_time(bar))]

    print(f"=== 갭 침범 (answer=없음, det=있음) ===\n마디: {gap_bars}\n")
    print(f"=== 빠진 마디 (answer=있음, det=없음) ===\n마디: {miss_bars}\n")


if __name__ == "__main__":
    main()
