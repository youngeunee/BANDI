from __future__ import annotations

from pathlib import Path

from music21 import clef, converter, instrument, stream, tempo


def _clean_midi_meta(score_obj: stream.Score, tempo_bpm: float) -> None:
    """MIDI 파싱 후 중복 템포·악기 변경 이벤트를 정리한다.

    - MetronomeMark: 파싱된 것 전부 제거 후 Score 최상단에 하나만 삽입
    - Instrument: 각 파트에서 첫 번째만 유지하고 나머지 제거 (MuseScore 'change instrument' 방지)
    """
    # 1) 기존 MetronomeMark 전부 제거
    for el in list(score_obj.recurse().getElementsByClass(tempo.MetronomeMark)):
        if el.activeSite is not None:
            el.activeSite.remove(el)
    score_obj.insert(0, tempo.MetronomeMark(number=float(tempo_bpm)))

    # 2) 각 파트의 첫 번째 Instrument만 유지
    for part in score_obj.parts:
        insts = list(part.recurse().getElementsByClass(instrument.Instrument))
        for extra in insts[1:]:
            if extra.activeSite is not None:
                extra.activeSite.remove(extra)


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
    _clean_midi_meta(score, tempo_bpm)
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

    parts = list(parsed.parts)
    if len(parts) < 2:
        _clean_midi_meta(parsed, tempo_bpm)
        parsed.write("musicxml", fp=str(musicxml_out))
        return musicxml_out

    p_right = parts[0]
    p_left = parts[1]

    p_right.partName = "Piano"
    p_right.partAbbreviation = "Pno."
    p_left.partName = "Piano"
    p_left.partAbbreviation = "Pno."

    # 기존 Instrument 전부 제거 후 올바른 것 하나만 삽입
    for part, cle in ((p_right, clef.TrebleClef()), (p_left, clef.BassClef())):
        for inst in list(part.recurse().getElementsByClass(instrument.Instrument)):
            if inst.activeSite is not None:
                inst.activeSite.remove(inst)
        part.insert(0, instrument.Piano())
        part.insert(0, cle)

    score = stream.Score()
    score.append(p_right)
    score.append(p_left)
    _clean_midi_meta(score, tempo_bpm)
    score.write("musicxml", fp=str(musicxml_out))
    return musicxml_out
