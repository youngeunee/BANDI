"""드럼 MIDI → MusicXML 시 music21 내부 오류(빈 악보/예외) 완화.

MIDI(ch.10) 재수입 시 음표마다 HiHat 등 storedInstrument 가 붙고 파트에
Percussion / UnpitchedPercussion 이 중복되면, MusicXML export 가
`Instrument ... not found in instrumentStream` 으로 실패한다.
파트를 단일 Drumset 으로 맞추고 코드 멤버의 storedInstrument 를 제거한다.
(표시용 display-step/octave 는 유지)
"""

from __future__ import annotations

from pathlib import Path

from music21 import clef, instrument, note, stream
from music21.percussion import PercussionChord

from bandi_score.drums.drum_musicxml_kit import gm_display
from bandi_score.drums.export_utils import write_drum_musicxml


def part_has_percussion_chord(part: stream.Part) -> bool:
    return any(isinstance(n, PercussionChord) for n in part.flatten().notes)


def _unpitched_display_from_gm_instrument(unp: note.Unpitched) -> None:
    """MIDI 재수입 unpitched: percMapPitch → MusicXML 표시(역맵과 일치)."""
    inst = unp.storedInstrument
    if inst is None:
        return
    m = getattr(inst, "percMapPitch", None)
    if m is None:
        return
    step, octv = gm_display(int(m))
    unp.displayStep = step
    unp.displayOctave = octv


def _force_percussion_clef_first_measure(part: stream.Part) -> None:
    """MusicXML export 가 unpitched 에 대해 G谱号로 덮어쓰는 경우가 있어 첫 마디에 명시."""
    m0 = part.measure(1)
    if m0 is None:
        return
    for c in list(m0.getElementsByClass(clef.Clef)):
        m0.remove(c)
    m0.insert(0, clef.PercussionClef())


def normalize_part_drums_for_musicxml_export(part: stream.Part) -> None:
    if not part_has_percussion_chord(part):
        return
    for inst in list(part.flatten().getInstruments()):
        site = inst.activeSite
        if site is not None:
            site.remove(inst)
    drumset = instrument.UnpitchedPercussion()
    drumset.instrumentName = "Drumset"
    drumset.midiChannel = 9
    part.insert(0, drumset)
    for el in part.flatten().notes:
        if isinstance(el, PercussionChord):
            for sub in el.notes:
                if isinstance(sub, note.Unpitched):
                    _unpitched_display_from_gm_instrument(sub)
                    sub.storedInstrument = None
        elif isinstance(el, note.Unpitched):
            _unpitched_display_from_gm_instrument(el)
            el.storedInstrument = None
    _force_percussion_clef_first_measure(part)


def normalize_score_drums_for_musicxml_export(score: stream.Score) -> None:
    for part in score.parts:
        normalize_part_drums_for_musicxml_export(part)


def midi_drums_to_musicxml(midi_path: Path, xml_path: Path) -> None:
    from music21 import converter

    midi_path = midi_path.resolve()
    xml_path = xml_path.resolve()
    if not midi_path.is_file():
        raise FileNotFoundError(str(midi_path))
    score = converter.parse(str(midi_path))
    if isinstance(score, stream.Score):
        normalize_score_drums_for_musicxml_export(score)
    elif isinstance(score, stream.Part):
        normalize_part_drums_for_musicxml_export(score)
    xml_path.parent.mkdir(parents=True, exist_ok=True)
    write_drum_musicxml(score, xml_path)


def main() -> None:
    import argparse

    p = argparse.ArgumentParser(description="드럼 MIDI → MusicXML (music21 재수입 보정)")
    p.add_argument("midi", type=Path)
    p.add_argument("musicxml", type=Path)
    args = p.parse_args()
    midi_drums_to_musicxml(args.midi, args.musicxml)
    print(args.musicxml)


if __name__ == "__main__":
    main()
