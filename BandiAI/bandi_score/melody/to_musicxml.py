from __future__ import annotations

from pathlib import Path

from music21 import converter, tempo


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
