"""GM 드럼 MIDI → MusicXML용 unpitched 표기 (피아노형 <pitch> 출력 방지)."""

from __future__ import annotations

from music21 import instrument, note
from music21.midi.percussion import MIDIPercussionException, PercussionMapper
from music21.percussion import PercussionChord

from bandi_score.drums.drum_musicxml_kit import gm_display

_PM = PercussionMapper()


def gm_midi_to_unpitched(midi: int) -> note.Unpitched:
    """General MIDI 퍼커션 번호(35–81)를 Unpitched + storedInstrument 로 변환."""
    m = int(midi)
    unp = note.Unpitched()
    try:
        inst = _PM.midiPitchToInstrument(m)
    except MIDIPercussionException:
        if m == 51:
            inst = instrument.UnpitchedPercussion()
            inst.instrumentName = "Ride Cymbal"
            inst.inGMPercMap = True
            inst.percMapPitch = 51
        elif m == 53:
            inst = instrument.UnpitchedPercussion()
            inst.instrumentName = "Ride Bell"
            inst.inGMPercMap = True
            inst.percMapPitch = 53
        else:
            inst = instrument.UnpitchedPercussion()
            inst.inGMPercMap = True
            inst.percMapPitch = m
    try:
        inst.percMapPitch = m
    except Exception:
        setattr(inst, "percMapPitch", m)
    unp.storedInstrument = inst
    step, octv = gm_display(m)
    unp.displayStep = step
    unp.displayOctave = octv
    return unp


def gm_pitches_to_percussion_chord(pitches: list[int]) -> PercussionChord:
    notes = [gm_midi_to_unpitched(int(m)) for m in pitches]
    return PercussionChord(notes)
