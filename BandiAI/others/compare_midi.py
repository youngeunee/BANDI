"""
Measure-by-measure MIDI comparison between answer and pyin output.
Usage: python compare_midi.py
"""
from __future__ import annotations
import pretty_midi
import numpy as np
from pathlib import Path
from collections import defaultdict

ANSWER_MID = Path("vocal_stage_output/midi/vocal/happy_answer.mid")
PYIN_MID   = Path("vocal_stage_output/midi/vocal/happy/vocal_melody.mid")

BPM        = 160.0
BEATS_PER_BAR = 4
OFFSET     = 1.98   # pyin starts this many seconds late vs answer


def notes_in_bar(notes, bar_start_sec, bar_end_sec):
    """Return notes whose onset falls within [bar_start, bar_end)."""
    return [n for n in notes if bar_start_sec <= n.start < bar_end_sec]


def pitch_classes(notes):
    return set(n.pitch % 12 for n in notes)


def pitch_class_overlap(a_notes, b_notes):
    """Weighted pitch-class overlap (Jaccard on pitch-class sets)."""
    if not a_notes and not b_notes:
        return 1.0   # both empty → perfect match
    a_pcs = pitch_classes(a_notes)
    b_pcs = pitch_classes(b_notes)
    if not a_pcs and not b_pcs:
        return 1.0
    if not a_pcs or not b_pcs:
        return 0.0
    inter = len(a_pcs & b_pcs)
    union = len(a_pcs | b_pcs)
    return inter / union


NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B']

def pc_str(notes):
    if not notes:
        return "(없음)"
    pcs = sorted(set(n.pitch % 12 for n in notes))
    return " ".join(NOTE_NAMES[pc] for pc in pcs)


def bar_index_to_time(bar_idx, bpm=BPM, beats_per_bar=BEATS_PER_BAR):
    beat_sec = 60.0 / bpm
    return bar_idx * beats_per_bar * beat_sec, (bar_idx + 1) * beats_per_bar * beat_sec


def main():
    ans_pm   = pretty_midi.PrettyMIDI(str(ANSWER_MID))
    pyin_pm  = pretty_midi.PrettyMIDI(str(PYIN_MID))

    ans_notes  = ans_pm.instruments[0].notes
    pyin_notes = pyin_pm.instruments[0].notes

    # Shift pyin notes by -OFFSET for alignment comparison
    class FakeNote:
        def __init__(self, n, shift):
            self.pitch = n.pitch
            self.start = n.start - shift
            self.end   = n.end - shift
            self.velocity = n.velocity

    pyin_shifted = [FakeNote(n, OFFSET) for n in pyin_notes]

    # determine total bars
    ans_end  = max(n.end for n in ans_notes)
    pyin_end = max(n.start - OFFSET for n in pyin_notes)
    total_sec = max(ans_end, pyin_end)
    beat_sec = 60.0 / BPM
    bar_sec  = beat_sec * BEATS_PER_BAR
    n_bars   = int(np.ceil(total_sec / bar_sec))

    print(f"Answer: {len(ans_notes)} notes,  pyin: {len(pyin_notes)} notes")
    print(f"BPM={BPM}, bar={bar_sec:.3f}s, OFFSET={OFFSET}s, total {n_bars} bars\n")
    print(f"{'Bar':>4}  {'Start':>6}  {'Answer pcs':<22}  {'Pyin pcs':<22}  {'Score':>6}  {'Status'}")
    print("-" * 85)

    ok_bars = 0
    total_bars = 0

    for bar in range(n_bars):
        bs, be = bar_index_to_time(bar)
        a_notes = notes_in_bar(ans_notes, bs, be)
        p_notes = notes_in_bar(pyin_shifted, bs, be)

        # skip bars with nothing in either
        if not a_notes and not p_notes:
            continue
        total_bars += 1

        score = pitch_class_overlap(a_notes, p_notes)
        status = "OK" if score >= 0.7 else "X "
        if score >= 0.7:
            ok_bars += 1

        a_str = pc_str(a_notes)
        p_str = pc_str(p_notes)
        print(f"{bar+1:>4}  {bs:>6.2f}s  {a_str:<22}  {p_str:<22}  {score:>6.2f}  {status}")

    print("-" * 85)
    print(f"\n총 {total_bars}마디 중 {ok_bars}마디 ≥70% 일치 ({100*ok_bars/total_bars:.1f}%)\n")

    # Gap analysis: bars where answer is empty but pyin has notes
    print("=== 갭 침범 (answer=없음, pyin=있음) ===")
    gap_bars = []
    for bar in range(n_bars):
        bs, be = bar_index_to_time(bar)
        a_notes = notes_in_bar(ans_notes, bs, be)
        p_notes = notes_in_bar(pyin_shifted, bs, be)
        if not a_notes and p_notes:
            gap_bars.append(bar+1)
    print(f"마디: {gap_bars}\n")

    # Miss analysis: bars where answer has notes but pyin is empty
    print("=== 빠진 마디 (answer=있음, pyin=없음) ===")
    miss_bars = []
    for bar in range(n_bars):
        bs, be = bar_index_to_time(bar)
        a_notes = notes_in_bar(ans_notes, bs, be)
        p_notes = notes_in_bar(pyin_shifted, bs, be)
        if a_notes and not p_notes:
            miss_bars.append(bar+1)
    print(f"마디: {miss_bars}\n")


if __name__ == "__main__":
    main()
