"""드럼 스코어 MIDI / MusicXML 쓰기 — 옵션을 한곳에서만 정한다.

music21 기본 makeNotation=True 는 타악 파트 clef/표기를 다시 손대면서
뷰어에서 이상하게 보이거나, 예전 <pitch> 스코어와 동작이 달라질 수 있다.
드럼 전사/데모 출력은 모두 여기 경유.
"""

from __future__ import annotations

from pathlib import Path

from music21 import stream

from bandi_score.drums.drum_musicxml_kit import (
    flatten_drum_gm_for_score,
    patch_musicxml_drumkit,
    postprocess_drum_musicxml_display,
)


def _count_unpitched_notes_xml(path: Path) -> int:
    import xml.etree.ElementTree as ET

    root = ET.parse(str(path)).getroot()
    n = 0
    for part_el in root.findall("part"):
        for meas in part_el.findall("measure"):
            for note_el in meas.findall("note"):
                if note_el.find("rest") is not None:
                    continue
                if note_el.find("unpitched") is not None:
                    n += 1
    return n


def write_drum_midi(score: stream.Score, fp: Path) -> None:
    fp = Path(fp)
    fp.parent.mkdir(parents=True, exist_ok=True)
    if fp.exists():
        fp.unlink()
    score.write("midi", fp=str(fp))


def _score_has_measures(score: stream.Score) -> bool:
    for p in score.parts:
        if list(p.getElementsByClass(stream.Measure)):
            return True
    return False


def write_drum_musicxml(score: stream.Score, fp: Path) -> None:
    fp = Path(fp)
    fp.parent.mkdir(parents=True, exist_ok=True)
    if fp.exists():
        fp.unlink()
    # MIDI 재수입 등 이미 마디가 있으면 makeNotation=False 로 clef 등 덮어쓰기 완화.
    # 전사/데모처럼 마디 없이 insert 만 한 스코어는 True 로 마디 생성(필수).
    make_notation = not _score_has_measures(score)
    score.write("musicxml", fp=str(fp), makeNotation=make_notation)
    seq = flatten_drum_gm_for_score(score)
    if seq and len(seq) == _count_unpitched_notes_xml(fp):
        patch_musicxml_drumkit(fp, seq)
    postprocess_drum_musicxml_display(fp)
