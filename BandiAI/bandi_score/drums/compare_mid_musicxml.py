"""드럼 MIDI vs MusicXML 비교(리듬·동시음 개수 + 한계 안내).

music21은 MusicXML의 <unpitched>만으로 GM 번호를 완벽히 복원하지 못하고,
XML→MIDI 재출력 시 기본음(60)으로 무너지는 경우가 많다.
정확한 퍼커션 번호는 mido로 읽은 원본 MIDI를 기준으로 한다.
"""

from __future__ import annotations

import argparse
from collections import defaultdict
from pathlib import Path

import mido
from music21 import converter, note, percussion


def ch10_note_ons_by_tick(mid_path: Path) -> list[tuple[int, int]]:
    mid = mido.MidiFile(str(mid_path))
    out: list[tuple[int, int]] = []
    for tr in mid.tracks:
        abs_tick = 0
        for msg in tr:
            abs_tick += msg.time
            if msg.type == "note_on" and msg.velocity > 0 and msg.channel == 9:
                out.append((abs_tick, int(msg.note)))
    out.sort()
    return out


def music21_chord_slots_from_midi(mid_path: Path) -> list[tuple[float, tuple[int, ...]]]:
    """MIDI import 시 storedInstrument.percMapPitch 로 GM 번호 복원 가능."""
    s = converter.parse(str(mid_path))
    slots: list[tuple[float, tuple[int, ...]]] = []
    for n in s.flatten().notes:
        if not isinstance(n, percussion.PercussionChord):
            continue
        mids: list[int] = []
        for x in n.notes:
            if isinstance(x, note.Unpitched) and x.storedInstrument:
                pm = getattr(x.storedInstrument, "percMapPitch", None)
                if pm is not None:
                    mids.append(int(pm))
        if mids:
            slots.append((round(float(n.offset), 6), tuple(sorted(mids))))
    return sorted(slots)


def music21_chord_slots_from_xml(xml_path: Path) -> list[tuple[float, tuple[int, ...]]]:
    """XML 재수입 시 storedInstrument 가 없으면 표시만으로 역산(하이햇 42→41 오류 가능)."""
    from music21 import pitch as m21pitch

    s = converter.parse(str(xml_path))
    slots: list[tuple[float, tuple[int, ...]]] = []
    for n in s.flatten().notes:
        if not isinstance(n, percussion.PercussionChord):
            continue
        mids: list[int] = []
        for x in n.notes:
            if not isinstance(x, note.Unpitched):
                continue
            inst = x.storedInstrument
            if inst is not None and getattr(inst, "percMapPitch", None) is not None:
                mids.append(int(inst.percMapPitch))
            else:
                mids.append(
                    int(m21pitch.Pitch(step=x.displayStep, octave=x.displayOctave).midi)
                )
        if mids:
            slots.append((round(float(n.offset), 6), tuple(sorted(mids))))
    return sorted(slots)


def tick_onset_groups(mid_path: Path) -> dict[int, list[int]]:
    """같은 tick 의 ch10 노트를 한 덩어리로."""
    g: dict[int, list[int]] = defaultdict(list)
    for tick, pitch in ch10_note_ons_by_tick(mid_path):
        g[tick].append(pitch)
    return {t: sorted(v) for t, v in sorted(g.items())}


def compare(mid_path: Path, xml_path: Path) -> None:
    sm = music21_chord_slots_from_midi(mid_path)
    sx = music21_chord_slots_from_xml(xml_path)
    print(f"MIDI(slots from music21 import): {len(sm)}")
    print(f"XML(slots from music21 import): {len(sx)}")
    if sm == sx:
        print("슬롯(시작 위치 + GM 번호 튜플): 완전 일치")
    else:
        print("슬롯: 불일치 (표시만 있는 XML은 F/F# 구분 등으로 GM 역산 오류 가능)")
        for i, (a, b) in enumerate(zip(sm, sx)):
            if a != b:
                print(f"  첫 차이 index={i}\n    MIDI {a}\n    XML  {b}")
                break
    ticks = tick_onset_groups(mid_path)
    print(f"mido ch10 onset 그룹 수: {len(ticks)}")
    total_on = sum(len(v) for v in ticks.values())
    print(f"mido ch10 note_on 개수(코드 음표 수): {total_on}")


def main() -> None:
    p = argparse.ArgumentParser(description="드럼 MIDI vs MusicXML 비교")
    p.add_argument("midi", type=Path)
    p.add_argument("musicxml", type=Path)
    args = p.parse_args()
    compare(args.midi.resolve(), args.musicxml.resolve())


if __name__ == "__main__":
    main()
