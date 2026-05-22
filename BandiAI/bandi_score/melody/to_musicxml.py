from __future__ import annotations

from pathlib import Path

from music21 import clef, converter, instrument, stream, tempo


def melody_midi_to_musicxml(
    midi_path: Path,
    musicxml_out: Path,
    *,
    tempo_bpm: float,
) -> Path:
    midi_path = Path(midi_path)
    musicxml_out = Path(musicxml_out)
    musicxml_out.parent.mkdir(parents=True, exist_ok=True)
    score = converter.parse(str(midi_path))
    mm = tempo.MetronomeMark(number=float(tempo_bpm))
    score.insert(0, mm)
    score.write("musicxml", fp=str(musicxml_out))
    return musicxml_out


def piano_midi_to_musicxml(
    midi_path: Path,
    musicxml_out: Path,
    *,
    tempo_bpm: float,
) -> Path:
    """두 트랙(오른손 ch0, 왼손 ch1) MIDI를 그랜드 스태프 MusicXML로 변환."""
    midi_path = Path(midi_path)
    musicxml_out = Path(musicxml_out)
    musicxml_out.parent.mkdir(parents=True, exist_ok=True)

    parsed = converter.parse(str(midi_path))
    mm = tempo.MetronomeMark(number=float(tempo_bpm))

    parts = list(parsed.parts)
    if len(parts) < 2:
        parsed.insert(0, mm)
        parsed.write("musicxml", fp=str(musicxml_out))
        return musicxml_out

    p_right = parts[0]
    p_left = parts[1]

    p_right.partName = "Piano"
    p_right.partAbbreviation = "Pno."
    p_right.insert(0, instrument.Piano())
    p_right.insert(0, clef.TrebleClef())

    p_left.partName = "Piano"
    p_left.partAbbreviation = "Pno."
    p_left.insert(0, instrument.Piano())
    p_left.insert(0, clef.BassClef())

    score = stream.Score()
    score.insert(0, mm)
    score.append(p_right)
    score.append(p_left)
    score.write("musicxml", fp=str(musicxml_out))
    return musicxml_out
