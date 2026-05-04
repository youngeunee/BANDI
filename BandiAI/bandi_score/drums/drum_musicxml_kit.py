"""드럼 MusicXML: MuseScore 호환 표시 위치 + 파트별 악기 ID (노트마다 <instrument>)."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path

from music21 import note, stream
from music21.percussion import PercussionChord


def _build_gm_display_and_inverse() -> tuple[dict[int, tuple[str, int]], dict[tuple[str, int], int]]:
    """(step, octave) 전역 유일: 자주 쓰는 GM은 읽기 좋은 위치, 나머지는 빈 칸 채움."""
    preferred: dict[int, tuple[str, int]] = {
        35: ("B", 3),
        36: ("F", 4),
        37: ("D", 4),
        38: ("C", 5),
        39: ("A", 4),
        40: ("G", 4),
        41: ("F", 3),
        42: ("G", 5),
        43: ("A", 3),
        44: ("C", 3),
        45: ("D", 3),
        46: ("B", 5),
        47: ("E", 3),
        48: ("C", 4),
        49: ("A", 5),
        50: ("E", 5),
        51: ("F", 5),
        52: ("B", 4),
        53: ("C", 6),
    }
    used: set[tuple[str, int]] = set()
    for _m, t in preferred.items():
        if t in used:
            raise RuntimeError(f"duplicate drum display {t}")
        used.add(t)
    display: dict[int, tuple[str, int]] = dict(preferred)
    steps = ("C", "D", "E", "F", "G", "A", "B")
    for m in range(35, 82):
        if m in display:
            continue
        placed = False
        for octv in range(2, 9):
            for s in steps:
                key = (s, octv)
                if key not in used:
                    display[m] = key
                    used.add(key)
                    placed = True
                    break
            if placed:
                break
        if not placed:
            display[m] = ("C", 5)
    inverse: dict[tuple[str, int], int] = {}
    for k, v in display.items():
        inverse[v] = k
    return display, inverse


_GM_DISPLAY, _INVERSE_DISPLAY = _build_gm_display_and_inverse()

_GM_NAMES: dict[int, str] = {
    # MuseScore 정답 MXL과 동일한 드럼셋 이름: "Acoustic Bass Drum"은 내부 맵에서
    # 노트가 과하게 아래로 그려지는 경우가 있어 Bass Drum 1/2 로 통일한다.
    35: "Bass Drum 1",
    36: "Bass Drum 2",
    37: "Side Stick",
    38: "Acoustic Snare",
    39: "Hand Clap",
    40: "Electric Snare",
    41: "Low Floor Tom",
    42: "Closed Hi-Hat",
    43: "High Floor Tom",
    44: "Pedal Hi-Hat",
    45: "Low Tom",
    46: "Open Hi-Hat",
    47: "Low-Mid Tom",
    48: "Hi-Mid Tom",
    49: "Crash Cymbal 1",
    50: "High Tom",
    51: "Ride Cymbal 1",
    52: "Chinese Cymbal",
    53: "Ride Bell",
    54: "Tambourine",
    55: "Splash Cymbal",
    56: "Cowbell",
    57: "Crash Cymbal 2",
    58: "Vibraslap",
    59: "Ride Cymbal 2",
    60: "Hi Bongo",
    61: "Low Bongo",
    62: "Mute Hi Conga",
    63: "Open Hi Conga",
    64: "Low Conga",
    65: "High Timbale",
    66: "Low Timbale",
    67: "High Agogo",
    68: "Low Agogo",
    69: "Cabasa",
    70: "Maracas",
    71: "Short Whistle",
    72: "Long Whistle",
    73: "Short Guiro",
    74: "Long Guiro",
    75: "Claves",
    76: "Hi Woodblock",
    77: "Low Woodblock",
    78: "Mute Cuica",
    79: "Open Cuica",
    80: "Mute Triangle",
    81: "Open Triangle",
}


def gm_display(midi: int) -> tuple[str, int]:
    m = int(midi)
    if 35 <= m <= 81:
        return _GM_DISPLAY[m]
    return ("C", 5)


def gm_score_instrument_name(midi: int) -> str:
    return _GM_NAMES.get(int(midi), f"Percussion {int(midi)}")


def _perc_map_pitch_from_unpitched(unp: note.Unpitched) -> int | None:
    inst = unp.storedInstrument
    if inst is None:
        return None
    pmp = getattr(inst, "percMapPitch", None)
    if pmp is not None:
        return int(pmp)
    return None


def flatten_drum_gm_sequence(part: stream.Part) -> list[int]:
    """파트 내 음표 순서(코드 멤버 순)와 동일한 GM 번호 시퀀스."""
    out: list[int] = []
    for el in part.flatten().notesAndRests:
        if isinstance(el, PercussionChord):
            for sub in el.notes:
                if isinstance(sub, note.Unpitched):
                    m = _perc_map_pitch_from_unpitched(sub)
                    if m is not None:
                        out.append(m)
        elif isinstance(el, note.Unpitched):
            m = _perc_map_pitch_from_unpitched(el)
            if m is not None:
                out.append(m)
    return out


def flatten_drum_gm_from_display(part: stream.Part) -> list[int]:
    """storedInstrument 가 없을 때 (display-step, display-octave) 로 GM 복원."""
    out: list[int] = []
    for el in part.flatten().notesAndRests:
        if isinstance(el, PercussionChord):
            for sub in el.notes:
                if isinstance(sub, note.Unpitched):
                    key = (str(sub.displayStep), int(sub.displayOctave))
                    out.append(_INVERSE_DISPLAY.get(key, 38))
        elif isinstance(el, note.Unpitched):
            key = (str(el.displayStep), int(el.displayOctave))
            out.append(_INVERSE_DISPLAY.get(key, 38))
    return out


def flatten_drum_gm_for_score(score: stream.Score) -> list[int]:
    for p in score.parts:
        if not isinstance(p, stream.Part):
            continue
        seq = flatten_drum_gm_sequence(p)
        if seq:
            return seq
    for p in score.parts:
        if isinstance(p, stream.Part):
            return flatten_drum_gm_from_display(p)
    return []


def _mx_sub(parent: ET.Element, tag: str, text: str | None = None) -> ET.Element:
    el = ET.SubElement(parent, tag)
    if text is not None:
        el.text = text
    return el


def patch_musicxml_drumkit(xml_path: Path, gm_sequence: list[str] | list[int]) -> None:
    """music21 기본 export 후: score-part 악기 목록 + 각 unpitched 노트에 <instrument id>."""
    xml_path = Path(xml_path)
    seq = [int(x) for x in gm_sequence]
    if not seq:
        return

    tree = ET.parse(str(xml_path))
    root = tree.getroot()

    part_list = root.find("part-list")
    if part_list is None:
        return
    score_parts = part_list.findall("score-part")
    parts = root.findall("part")
    if not score_parts or not parts:
        return

    sp = score_parts[0]
    part_el = parts[0]
    pid = sp.get("id") or "P1"
    prefix = f"{pid}-GM"

    used = sorted(set(seq))
    id_by_midi: dict[int, str] = {m: f"{prefix}{m}" for m in used}

    for child in list(sp):
        if child.tag in ("score-instrument", "midi-instrument"):
            sp.remove(child)

    for m in used:
        sid = id_by_midi[m]
        si = ET.Element("score-instrument", {"id": sid})
        _mx_sub(si, "instrument-name", gm_score_instrument_name(m))
        sp.append(si)
        mi = ET.Element("midi-instrument", {"id": sid})
        _mx_sub(mi, "midi-channel", "10")
        _mx_sub(mi, "midi-program", "1")
        mu = ET.SubElement(mi, "midi-unpitched")
        mu.text = str(m)
        sp.append(mi)

    it = iter(seq)
    for meas in part_el.findall("measure"):
        for note_el in meas.findall("note"):
            if note_el.find("rest") is not None:
                continue
            if note_el.find("unpitched") is None:
                continue
            try:
                m = next(it)
            except StopIteration:
                break
            sid = id_by_midi.get(m)
            if sid is None:
                continue
            for old in note_el.findall("instrument"):
                note_el.remove(old)
            ins = ET.Element("instrument", {"id": sid})
            note_el.insert(0, ins)

    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)


def _midi_from_instrument_id(note_el: ET.Element) -> int | None:
    for ins in note_el.findall("instrument"):
        iid = ins.get("id") or ""
        if "-GM" in iid:
            try:
                return int(iid.split("-GM", 1)[1])
            except ValueError:
                return None
    return None


# MuseScore 등은 midi-unpitched+악기명으로 내부 드럼맵 Y를 쓰며 <unpitched>만으로는 안 맞는 경우가 있다.
# 정답(그대에게.mxl, MuseScore보내기)의 default-y(tenths) 패턴을 GM에 맞춘다.
_GM_DEFAULT_Y_TENTHS: dict[int, str] = {
    35: "-35",
    36: "-35",
    38: "0",
    39: "-15",
    40: "0",
    41: "2",
    42: "-30",
    43: "5",
    44: "-35",
    45: "5",
    46: "-30",
    47: "5",
    48: "-10",
    49: "15",
    50: "10",
    51: "0",
}


def _remove_chord_elements(note_el: ET.Element) -> None:
    for ch in list(note_el.findall("chord")):
        note_el.remove(ch)


def _insert_chord_after_instrument(note_el: ET.Element) -> None:
    if note_el.find("chord") is not None:
        return
    ins = note_el.find("instrument")
    if ins is not None:
        ix = list(note_el).index(ins) + 1
    else:
        ix = 0
    note_el.insert(ix, ET.Element("chord"))


def _reanchor_kick_chord_notes(measure_el: ET.Element) -> None:
    """동일 시각 코드 그룹(앵커 + <chord/>…)에서 킥이 뒤에 있으면 MuseScore가 킥을 오선 아래로 깊게 쌓는다.
    크래시→스네어→킥 같은 3성부도 킥을 항상 맨 앞(앵커)으로 옮긴다."""
    for _ in range(64):
        idx = 0
        changed = False
        while True:
            children = list(measure_el)
            if idx >= len(children):
                break
            el = children[idx]
            if el.tag != "note" or el.find("rest") is not None:
                idx += 1
                continue
            if el.find("chord") is not None:
                idx += 1
                continue
            group = [el]
            j = idx + 1
            while j < len(children):
                nxt = children[j]
                if nxt.tag != "note" or nxt.find("rest") is not None:
                    break
                if nxt.find("chord") is None:
                    break
                group.append(nxt)
                j += 1
            if len(group) < 2:
                idx = j
                continue
            kicks = [n for n in group if _midi_from_instrument_id(n) in (35, 36)]
            if not kicks:
                idx = j
                continue
            if _midi_from_instrument_id(group[0]) in (35, 36) and group[0].find("chord") is None:
                idx = j
                continue
            others = [n for n in group if n not in kicks]
            new_order = kicks + others
            for n in group:
                _remove_chord_elements(n)
            for k, n in enumerate(new_order):
                if k > 0:
                    _insert_chord_after_instrument(n)
            pos = list(measure_el).index(group[0])
            for n in reversed(group):
                measure_el.remove(n)
            for k, n in enumerate(new_order):
                measure_el.insert(pos + k, n)
            changed = True
            break
        if not changed:
            return


def _sync_unpitched_display_and_musescore_y(note_el: ET.Element, midi: int) -> None:
    unp = note_el.find("unpitched")
    if unp is None:
        return
    step, octv = gm_display(int(midi))
    ds_el = unp.find("display-step")
    if ds_el is None:
        ds_el = ET.SubElement(unp, "display-step")
    ds_el.text = step
    do_el = unp.find("display-octave")
    if do_el is None:
        do_el = ET.SubElement(unp, "display-octave")
    do_el.text = str(int(octv))
    dy = _GM_DEFAULT_Y_TENTHS.get(int(midi))
    if dy is not None:
        note_el.set("default-y", dy)


def _is_spacing_ghost_rest(note_el: ET.Element) -> bool:
    r = note_el.find("rest")
    if r is None:
        return False
    if r.get("measure") == "yes":
        return False
    return note_el.get("print-object") == "no"


def _note_type_el(note_el: ET.Element) -> ET.Element | None:
    for tag in ("type",):
        el = note_el.find(tag)
        if el is not None:
            return el
    return None


def _apply_drum_head_and_stem(note_el: ET.Element, midi: int) -> None:
    typ = _note_type_el(note_el)
    if typ is None:
        return
    cym_hi = {42, 46, 49, 51}
    for tag in ("stem", "notehead"):
        for old in list(note_el):
            if old.tag == tag:
                note_el.remove(old)
    idx = list(note_el).index(typ) + 1
    if midi in cym_hi:
        nh = ET.Element("notehead")
        nh.text = "x"
        note_el.insert(idx, nh)
        idx += 1
        st = ET.Element("stem")
        st.text = "up"
        note_el.insert(idx, st)
    elif midi in (35, 36):
        st = ET.Element("stem")
        st.text = "down"
        note_el.insert(idx, st)
    else:
        st = ET.Element("stem")
        st.text = "up"
        note_el.insert(idx, st)


def postprocess_drum_musicxml_display(xml_path: Path) -> None:
    """뷰어에서 드럼 악보처럼 보이게: 유령 간격 쉼표 spacing, 심벌/햇 x 헤드+스템, GM별 default-y+unpitched 표시 동기화."""
    xml_path = Path(xml_path)
    tree = ET.parse(str(xml_path))
    root = tree.getroot()
    for part_el in root.findall("part"):
        for meas in part_el.findall("measure"):
            _reanchor_kick_chord_notes(meas)
            for note_el in meas.findall("note"):
                if _is_spacing_ghost_rest(note_el):
                    note_el.set("print-spacing", "no")
                if note_el.find("rest") is not None:
                    continue
                if note_el.find("unpitched") is None:
                    continue
                m = _midi_from_instrument_id(note_el)
                if m is None:
                    continue
                _sync_unpitched_display_and_musescore_y(note_el, m)
                _apply_drum_head_and_stem(note_el, m)

    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)
