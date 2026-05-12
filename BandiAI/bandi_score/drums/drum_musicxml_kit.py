"""드럼 MusicXML: MuseScore 호환 표시 위치 + 파트별 악기 ID (노트마다 <instrument>)."""

from __future__ import annotations

import copy
from dataclasses import dataclass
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

# 2성부 분리·스템 방향 공통: 킥·탐·사이드스틱 등은 아래로.
# GM43(High Floor Tom) 은 전사가 닫힌 하이햇(42) 과 혼동할 때가 많아 제외 — G5 등 상단 표기가 아래 성부로 가며 박이 어긋난다.
_LOW_STEM_VOICE_GMS = frozenset({35, 36, 37, 41, 45, 47, 48})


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
            # MuseScore 는 <unpitched>/<duration> 앞의 <instrument> 를 손상으로 간주하는 경우가 많다.
            insert_after: ET.Element | None = None
            for ch in list(note_el):
                if _xm_tag(ch.tag) == "duration":
                    insert_after = ch
                    break
            if insert_after is None:
                for ch in reversed(list(note_el)):
                    if _xm_tag(ch.tag) in ("unpitched", "pitch", "rest"):
                        insert_after = ch
                        break
            if insert_after is None:
                note_el.insert(0, ins)
            else:
                ix = list(note_el).index(insert_after) + 1
                note_el.insert(ix, ins)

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


def _build_instrument_id_to_unpitched_gm(root: ET.Element) -> dict[str, int]:
    """score-part의 midi-instrument id -> midi-unpitched(GM) 매핑을 만든다."""
    out: dict[str, int] = {}
    part_list = root.find("part-list")
    if part_list is None:
        return out
    for sp in part_list.findall("score-part"):
        for mi in sp.findall("midi-instrument"):
            iid = mi.get("id") or ""
            mu = mi.find("midi-unpitched")
            if not iid or mu is None or mu.text is None:
                continue
            t = mu.text.strip()
            if not t.isdigit():
                continue
            out[iid] = int(t)
    return out


def _midi_unpitched_gm(note_el: ET.Element, *, inst_id_to_gm: dict[str, int] | None = None) -> int | None:
    """노트에서 GM(unpitched)을 최대한 복원한다.

    1) patch_musicxml_drumkit의 `*-GMxx` suffix
    2) score-part의 midi-instrument id -> midi-unpitched 매핑
    """
    gm = _midi_from_instrument_id(note_el)
    if gm is not None:
        return int(gm)
    if not inst_id_to_gm:
        return None
    for ins in note_el.findall("instrument"):
        iid = ins.get("id") or ""
        if iid in inst_id_to_gm:
            return int(inst_id_to_gm[iid])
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


def _convert_struck_note_to_rest_in_place(note_el: ET.Element, *, spacing_ghost: bool = False) -> None:
    """duration/voice/type 은 유지하고 타격만 제거. spacing_ghost 이면 간격용 보이지 않는 쉼표."""
    note_el.attrib.pop("default-x", None)
    note_el.attrib.pop("default-y", None)
    note_el.attrib.pop("dynamics", None)
    for tag in ("chord", "unpitched", "instrument", "stem", "notehead", "beam", "notations", "lyric", "play", "sound"):
        for old in list(note_el.findall(tag)):
            note_el.remove(old)
    if note_el.find("rest") is None:
        note_el.insert(0, ET.Element("rest"))
    if spacing_ghost:
        note_el.set("print-object", "no")
        note_el.set("print-spacing", "no")
    else:
        note_el.attrib.pop("print-object", None)
        note_el.attrib.pop("print-spacing", None)


def _suppress_high_floor_tom_notes(root: ET.Element) -> None:
    """High Floor Tom(GM43) 은 전사·키트 매핑에서 하이햇 등과 혼동되기 쉬워 악보 후처리로 제거한다.

    - ``<chord/>`` 멤버만 해당하면 해당 ``<note>`` 만 삭제(다른 코드 음은 유지).
    - 단독 앵커면 동일 duration 의 보이지 않는 쉼표로 치환해 마디 길이를 유지한다.
    """
    hft_gm = 43
    for part_el in root.findall("part"):
        for meas in part_el.findall("measure"):
            for note_el in list(meas.findall("note")):
                if note_el.find("rest") is not None:
                    continue
                gm = _midi_from_instrument_id(note_el)
                if gm is None or int(gm) != hft_gm:
                    continue
                if note_el.find("chord") is not None:
                    meas.remove(note_el)
                else:
                    _convert_struck_note_to_rest_in_place(note_el, spacing_ghost=True)


def _remap_note_instrument_id_suffix(note_el: ET.Element, from_gm: int, to_gm: int) -> bool:
    """``<instrument id="...-GM{from}">`` 를 ``...-GM{to}`` 로 바꾼다. 성공 시 True."""
    suf_from = f"-GM{int(from_gm)}"
    suf_to = f"-GM{int(to_gm)}"
    for ins in note_el.findall("instrument"):
        iid = ins.get("id") or ""
        if iid.endswith(suf_from):
            ins.set("id", iid[: -len(suf_from)] + suf_to)
            return True
    return False


def remap_ride_cymbal_to_closed_hihat_notes(root: ET.Element) -> None:
    """모든 GM51(Ride Cymbal 1) 타격을 GM42(Closed Hi-Hat) 로 바꾼다.

    ``patch_musicxml_drumkit`` 가 쓰는 ``*-GMxx`` id 규칙을 전제로 한다.
    part-list 에 GM42 가 없으면 MuseScore 가 깨질 수 있으나, 일반적인 내보내기에는 둘 다 정의돼 있다.
    """
    ride_gm, hh_gm = 51, 42
    for part_el in root.findall("part"):
        for meas in part_el.findall("measure"):
            for note_el in meas.findall("note"):
                if note_el.find("rest") is not None:
                    continue
                if _midi_from_instrument_id(note_el) != ride_gm:
                    continue
                if not _remap_note_instrument_id_suffix(note_el, ride_gm, hh_gm):
                    continue
                _sync_unpitched_display_and_musescore_y(note_el, hh_gm)
                _apply_drum_head_and_stem(note_el, hh_gm)
                _ensure_staff_one_at_note_end(note_el)


def apply_ride_to_closed_hihat_remap_musicxml(xml_path: Path) -> None:
    """이미 저장된 드럼 MusicXML 전체에 Ride→Closed HH 리맵을 적용하고 다시 저장한다."""
    xml_path = Path(xml_path)
    tree = ET.parse(str(xml_path))
    root = tree.getroot()
    remap_ride_cymbal_to_closed_hihat_notes(root)
    normalize_musicxml_notes_for_musescore(root)
    uniform_eighth_beams_musicxml(root)
    normalize_musicxml_notes_for_musescore(root)
    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)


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


def _sync_unpitched_display_and_musescore_y(
    note_el: ET.Element,
    midi: int,
    *,
    display_by_gm: dict[int, tuple[str, int]] | None = None,
) -> None:
    unp = note_el.find("unpitched")
    if unp is None:
        return
    m = int(midi)
    if display_by_gm is not None and m in display_by_gm:
        step, octv = display_by_gm[m]
    else:
        step, octv = gm_display(m)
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
    elif midi in _LOW_STEM_VOICE_GMS:
        st = ET.Element("stem")
        st.text = "down"
        note_el.insert(idx, st)
    else:
        st = ET.Element("stem")
        st.text = "up"
        note_el.insert(idx, st)


def _ensure_staff_one_at_note_end(note_el: ET.Element) -> None:
    """MusicXML 권장 순서상 staff 는 type/stem 등 뒤; 일부 뷰어는 명시적 staff 없으면 타악을 안 그린다."""
    tag = lambda t: t.split("}")[-1] if "}" in t else t
    if any(tag(s.tag) == "staff" for s in note_el):
        return
    if note_el.find("voice") is None:
        return
    stf = ET.Element("staff")
    stf.text = "1"
    note_el.append(stf)


def _normalize_voice_zero_to_one(part_el: ET.Element) -> None:
    """music21 은 타악 노트에 voice 0 을 쓰지만, MuseScore 정답 내보내기는 항상 voice 1.

    MuseScore 에서 voice 0 만 있는 드럼 파트가 표시되지 않거나 전 마디 쉼표만 보이는 경우가 있음.
    """
    tag = lambda t: t.split("}")[-1] if "}" in t else t
    for meas in part_el.findall("measure"):
        for note_el in meas.findall("note"):
            for sub in note_el:
                if tag(sub.tag) != "voice":
                    continue
                if (sub.text or "").strip() == "0":
                    sub.text = "1"


def _strip_musescore_hidden_voice_layer(measure_el: ET.Element) -> None:
    """music21 makeNotation 이 추가하는 voice 1 전체 마디 쉼표 + backup 제거.

    MuseScore 등은 타악 파트에서 보조 성부(보통 전 마디 rest)만 그리는 경우가 있어,
    실제 노트가 있는 voice 0 이 안 보이는 현상이 난다.
    """
    tag = lambda t: t.split("}")[-1] if "}" in t else t
    to_remove: list[ET.Element] = []
    for ch in list(measure_el):
        if tag(ch.tag) == "backup":
            to_remove.append(ch)
            continue
        if tag(ch.tag) != "note":
            continue
        voice_el = None
        rest_el = None
        for sub in ch:
            st = tag(sub.tag)
            if st == "voice":
                voice_el = sub
            if st == "rest":
                rest_el = sub
        if voice_el is None or voice_el.text is None:
            continue
        try:
            vn = int(voice_el.text.strip())
        except ValueError:
            continue
        if vn == 0:
            continue
        if rest_el is not None and rest_el.get("measure") == "yes":
            to_remove.append(ch)
    for el in to_remove:
        measure_el.remove(el)


def _suppress_toms_when_hat_or_ride_present(
    measure_el: ET.Element,
    *,
    inst_id_to_gm: dict[str, int] | None = None,
) -> None:
    """같은 onset(시간)에 하이햇/라이드가 있으면 탐 계열은 제거한다.

    MuseScore/music21 export에서는 동시타격이 `<chord/>`로 안 묶이고 `backup`/voice로 분리될 수 있어
    **문서 순서가 아니라 onset 타임라인** 기준으로 판정한다.

    하이햇/라이드가 있는 슬롯에서도 킥(베이스 드럼 1)·스네어(어쿠스틱 스네어)는 공존 가능하므로 유지한다.
    """
    # Hat / ride family (GM)
    hat_or_ride = {42, 44, 46, 51, 53, 59}
    # Toms (GM)
    tom_gms = {41, 43, 45, 47, 48, 50}
    # Allowed to coexist with hat/ride
    keep_gms = {35, 36, 38}

    hits = _collect_struck_note_hits(measure_el, inst_id_to_gm=inst_id_to_gm)  # (onset_div, dur_div, gm, element)
    if not hits:
        return

    # onset별로 어떤 GM들이 찍혔는지 인덱싱
    gms_by_onset: dict[int, set[int]] = {}
    els_by_onset: dict[int, list[ET.Element]] = {}
    for onset_div, _dur_div, gm, el in hits:
        gms_by_onset.setdefault(int(onset_div), set()).add(int(gm))
        els_by_onset.setdefault(int(onset_div), []).append(el)

    for onset_div, gms in gms_by_onset.items():
        if not (gms & hat_or_ride):
            continue
        if not (gms & tom_gms):
            continue
        for el in list(els_by_onset.get(onset_div, [])):
            gm = _midi_unpitched_gm(el, inst_id_to_gm=inst_id_to_gm)
            if gm is None:
                continue
            gm_i = int(gm)
            if gm_i in keep_gms:
                continue
            if gm_i not in tom_gms:
                continue
            # chord 멤버는 노트 자체를 제거, 단일 노트면 rest로 전환
            if el.find("chord") is not None:
                try:
                    measure_el.remove(el)
                except ValueError:
                    pass
            else:
                _convert_struck_note_to_rest_in_place(el, spacing_ghost=False)


def postprocess_drum_musicxml_display(
    xml_path: Path,
    *,
    gm_display_positions: dict[int, tuple[str, int]] | None = None,
) -> None:
    """뷰어에서 드럼 악보처럼 보이게: 유령 간격 쉼표 spacing, 심벌/햇 x 헤드+스템, GM별 default-y+unpitched 표시 동기화.

    gm_display_positions 가 있으면 각 GM의 ``display-step`` / ``display-octave`` 는 정답 악보와 동일하게 맞춘다.
    """
    xml_path = Path(xml_path)
    tree = ET.parse(str(xml_path))
    root = tree.getroot()
    inst_id_to_gm = _build_instrument_id_to_unpitched_gm(root)
    for part_el in root.findall("part"):
        for meas in part_el.findall("measure"):
            _strip_musescore_hidden_voice_layer(meas)
            _reanchor_kick_chord_notes(meas)
            _suppress_toms_when_hat_or_ride_present(meas, inst_id_to_gm=inst_id_to_gm)
        _normalize_voice_zero_to_one(part_el)
        for meas in part_el.findall("measure"):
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
                _sync_unpitched_display_and_musescore_y(note_el, m, display_by_gm=gm_display_positions)
                _apply_drum_head_and_stem(note_el, m)
                _ensure_staff_one_at_note_end(note_el)
            for note_el in meas.findall("note"):
                if note_el.find("rest") is not None and note_el.find("voice") is not None:
                    _ensure_staff_one_at_note_end(note_el)

    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)


def _xm_tag(tag: str) -> str:
    return tag.split("}")[-1] if "}" in tag else tag


def _meas_div_time_from_measure(
    measure_el: ET.Element,
    *,
    fallback_div: int,
    fallback_beats_num: int,
    fallback_beats_den: int,
) -> tuple[int, int, int]:
    div = fallback_div
    bn, bd = fallback_beats_num, fallback_beats_den
    for ch in measure_el:
        if _xm_tag(ch.tag) != "attributes":
            continue
        for sub in ch:
            if _xm_tag(sub.tag) == "divisions" and sub.text and sub.text.strip().isdigit():
                div = int(sub.text.strip())
            if _xm_tag(sub.tag) == "time":
                for ts in sub:
                    if _xm_tag(ts.tag) == "beats" and ts.text and ts.text.strip().isdigit():
                        bn = int(ts.text.strip())
                    if _xm_tag(ts.tag) == "beat-type" and ts.text and ts.text.strip().isdigit():
                        bd = int(ts.text.strip())
        break
    return div, bn, bd


def _collect_struck_note_hits(
    measure_el: ET.Element,
    *,
    inst_id_to_gm: dict[str, int] | None = None,
) -> list[tuple[int, int, int, ET.Element]]:
    """문서 순서 타격 노트 → (onset_div, dur_div, gm, element).

    note의 `<instrument id>` 형식이 `*-GMxx`가 아닐 수 있어 score-part의 `midi-unpitched` 매핑을 fallback로 쓴다.
    """
    cursor_div = 0
    anchor_start_div = 0
    hits: list[tuple[int, int, int, ET.Element]] = []
    for el in measure_el:
        if _xm_tag(el.tag) != "note":
            continue
        rest = el.find("rest")
        dur_el = el.find("duration")
        if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
            continue
        dd = int(dur_el.text.strip())
        if rest is not None:
            cursor_div += dd
            continue
        chord = el.find("chord") is not None
        if chord:
            onset_div = anchor_start_div
        else:
            anchor_start_div = cursor_div
            onset_div = cursor_div
            cursor_div += dd
        gm = _midi_unpitched_gm(el, inst_id_to_gm=inst_id_to_gm)
        if gm is None:
            continue
        hits.append((onset_div, dd, int(gm), el))
    return hits


def _gap_rest_voice(div_gap: int, voice: int) -> ET.Element:
    n = ET.Element("note")
    n.set("print-object", "no")
    n.set("print-spacing", "no")
    ET.SubElement(n, "rest")
    ET.SubElement(n, "duration").text = str(int(div_gap))
    ET.SubElement(n, "voice").text = str(int(voice))
    return n


def _clone_note_voice_line(template: ET.Element, voice: int, *, chord_after: bool) -> ET.Element:
    el = copy.deepcopy(template)
    el.attrib.pop("default-y", None)
    for vo in list(el.findall("voice")):
        el.remove(vo)
    ins = el.find("instrument")
    ve = ET.Element("voice")
    ve.text = str(voice)
    if ins is not None:
        ix = list(el).index(ins) + 1
        el.insert(ix, ve)
    else:
        el.insert(0, ve)
    _remove_chord_elements(el)
    if chord_after:
        _insert_chord_after_instrument(el)
    el.attrib.pop("print-object", None)
    return el


def _emit_voice_note_sequence(
    voice_hits: list[tuple[int, int, ET.Element]],
    meas_end_div: int,
    voice: int,
) -> list[ET.Element]:
    """voice_hits: (onset_div, dur_div, template_note). 동일 onset 는 코드로 묶는다."""
    if meas_end_div <= 0:
        return []
    if not voice_hits:
        return [_gap_rest_voice(meas_end_div, voice)]

    hits_sorted = sorted(voice_hits, key=lambda x: x[0])
    out: list[ET.Element] = []
    cursor_div = 0
    i = 0
    while i < len(hits_sorted):
        onset_div, dd0, _ = hits_sorted[i]
        group: list[tuple[int, int, ET.Element]] = []
        while i < len(hits_sorted) and hits_sorted[i][0] == onset_div:
            group.append(hits_sorted[i])
            i += 1
        if onset_div > cursor_div:
            out.append(_gap_rest_voice(onset_div - cursor_div, voice))
            cursor_div = onset_div
        dd_last = dd0
        for k, (_, dd_k, el_k) in enumerate(group):
            dd_last = dd_k
            out.append(_clone_note_voice_line(el_k, voice, chord_after=(k > 0)))
        cursor_div += dd_last
    if cursor_div < meas_end_div:
        out.append(_gap_rest_voice(meas_end_div - cursor_div, voice))
    return out


def _maybe_reserialize_measure_dual_voice(measure_el: ET.Element, div: int, beats_num: int, beats_den: int) -> None:
    meas_len_ql = beats_num * 4.0 / beats_den
    meas_end_div = int(round(meas_len_ql * float(div)))

    hits_raw = _collect_struck_note_hits(measure_el)
    if not hits_raw:
        return

    by_onset: dict[int, list[tuple[int, int, ET.Element]]] = {}
    for onset_div, dd, gm, el in hits_raw:
        by_onset.setdefault(onset_div, []).append((dd, gm, el))

    low_gm = _LOW_STEM_VOICE_GMS
    has_low = any(g in low_gm for _, _, g, _ in hits_raw)
    has_high = any(g not in low_gm for _, _, g, _ in hits_raw)
    if not (has_low and has_high):
        return

    v1: list[tuple[int, int, ET.Element]] = []
    v2: list[tuple[int, int, ET.Element]] = []
    for onset_div in sorted(by_onset.keys()):
        grp = by_onset[onset_div]
        ups = [(dd, g, e) for dd, g, e in grp if g not in low_gm]
        lows = [(dd, g, e) for dd, g, e in grp if g in low_gm]
        for dd, _, el in ups:
            v1.append((onset_div, dd, el))
        for dd, _, el in lows:
            v2.append((onset_div, dd, el))

    if not v1 or not v2:
        return

    seq1 = _emit_voice_note_sequence(v1, meas_end_div, 1)
    seq2 = _emit_voice_note_sequence(v2, meas_end_div, 2)

    for ch in list(measure_el):
        if _xm_tag(ch.tag) == "note":
            measure_el.remove(ch)
    for el in seq1:
        measure_el.append(el)
    bk = ET.Element("backup")
    ET.SubElement(bk, "duration").text = str(meas_end_div)
    measure_el.append(bk)
    for el in seq2:
        measure_el.append(el)


# MusicXML 스키마 순서에 가깝게 맞추면 MuseScore 가 "corrupted" 로 거부하는 경우가 줄어든다.
_NOTE_CHILD_ORDER_MUSESCORE: tuple[str, ...] = (
    "grace",
    "cue",
    "chord",
    "pitch",
    "unpitched",
    "rest",
    "duration",
    "tie",
    "instrument",
    "footnote",
    "level",
    "voice",
    "type",
    "dot",
    "accidental",
    "time-modification",
    "stem",
    "notehead",
    "notehead-text",
    "staff",
    "beam",
    "notations",
    "lyric",
    "play",
    "sound",
)


def _measure_divisions_from_attributes(measure_el: ET.Element, fallback: int) -> int:
    for ch in measure_el:
        if _xm_tag(ch.tag) != "attributes":
            continue
        for sub in ch:
            if _xm_tag(sub.tag) == "divisions" and sub.text and sub.text.strip().isdigit():
                return int(sub.text.strip())
        break
    return fallback


def _simple_note_type_from_duration(dur: int, div: int) -> str:
    if div <= 0:
        return "quarter"
    ratio = float(dur) / float(div)
    for thresh, name in (
        (4.0, "whole"),
        (2.0, "half"),
        (1.0, "quarter"),
        (0.5, "eighth"),
        (0.25, "16th"),
        (0.125, "32nd"),
        (0.0625, "64th"),
    ):
        if abs(ratio - thresh) < 1e-5:
            return name
    return "quarter"


def _ensure_note_type_if_missing(note_el: ET.Element, measure_el: ET.Element, div_fallback: int) -> None:
    if note_el.find("type") is not None:
        return
    dur_el = note_el.find("duration")
    if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
        return
    dur = int(dur_el.text.strip())
    div = _measure_divisions_from_attributes(measure_el, div_fallback)
    typ = ET.Element("type")
    typ.text = _simple_note_type_from_duration(dur, div)
    note_el.append(typ)


def _normalize_one_note_children_for_musescore(note_el: ET.Element, order_map: dict[str, int]) -> None:
    children = list(note_el)
    if len(children) < 2:
        return

    def sort_key(entry: tuple[int, ET.Element]) -> tuple[int, int]:
        idx, ch = entry
        t = _xm_tag(ch.tag)
        return (order_map.get(t, 1000), idx)

    ordered = [c for _, c in sorted(enumerate(children), key=sort_key)]
    for ch in list(note_el):
        note_el.remove(ch)
    for ch in ordered:
        note_el.append(ch)


def normalize_musicxml_notes_for_musescore(root: ET.Element) -> None:
    """모든 <note> 자식 순서·쉼표 type 보강 — MuseScore 엄격 검사 완화."""
    order_map = {name: i for i, name in enumerate(_NOTE_CHILD_ORDER_MUSESCORE)}
    for part_el in root.findall("part"):
        last_div = 10080
        last_bn, last_bd = 4, 4
        for meas in part_el.findall("measure"):
            div, bn, bd = _meas_div_time_from_measure(
                meas,
                fallback_div=last_div,
                fallback_beats_num=last_bn,
                fallback_beats_den=last_bd,
            )
            last_div, last_bn, last_bd = div, bn, bd
            for note_el in meas.findall("note"):
                _ensure_note_type_if_missing(note_el, meas, last_div)
                _normalize_one_note_children_for_musescore(note_el, order_map)


def _split_measure_chunks_by_backup(measure_el: ET.Element) -> list[list[ET.Element]]:
    chunks: list[list[ET.Element]] = []
    cur: list[ET.Element] = []
    for ch in measure_el:
        if _xm_tag(ch.tag) == "backup":
            chunks.append(cur)
            cur = []
            continue
        cur.append(ch)
    chunks.append(cur)
    return chunks


def _strip_beam_elements(note_el: ET.Element) -> None:
    for ch in list(note_el):
        if _xm_tag(ch.tag) == "beam":
            note_el.remove(ch)


def _note_duration_int(note_el: ET.Element) -> int | None:
    dur_el = note_el.find("duration")
    if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
        return None
    try:
        return int(dur_el.text.strip())
    except ValueError:
        return None


def _note_beam_rhythm(note_el: ET.Element, divisions: int) -> tuple[str, int] | None:
    """연속 빔 후보: ('eighth', step_div) 또는 ('16th', step_div), 아니면 None."""
    d = _note_duration_int(note_el)
    if d is None:
        return None
    eighth_d = max(1, int(divisions) // 2)
    six_d = max(1, int(divisions) // 4)
    typ = None
    for ch in note_el:
        if _xm_tag(ch.tag) == "type":
            typ = (ch.text or "").strip()
            break
    if typ == "eighth" and d == eighth_d:
        return ("eighth", eighth_d)
    if typ == "16th" and d == six_d:
        return ("16th", six_d)
    if typ is None or typ in ("eighth", "16th"):
        if d == eighth_d:
            return ("eighth", eighth_d)
        if d == six_d:
            return ("16th", six_d)
    return None


def _collect_onset_groups_voice_chunk(chunk: list[ET.Element]) -> list[tuple[int, list[ET.Element]]]:
    """backup 한 구간(voice 한 줄)에서 (onset_div, 해당 onset 노트들) — 코드는 같은 onset 에 묶는다."""
    groups: list[tuple[int, list[ET.Element]]] = []
    cursor_div = 0
    anchor_start_div = 0
    current: list[ET.Element] = []

    def flush() -> None:
        nonlocal current
        if current:
            groups.append((anchor_start_div, list(current)))
            current = []

    for el in chunk:
        if _xm_tag(el.tag) != "note":
            continue
        rest = None
        for sub in el:
            if _xm_tag(sub.tag) == "rest":
                rest = sub
                break
        dur_el = el.find("duration")
        if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
            continue
        dd = int(dur_el.text.strip())
        if rest is not None:
            flush()
            cursor_div += dd
            continue
        chord = el.find("chord") is not None
        if chord:
            current.append(el)
        else:
            flush()
            anchor_start_div = cursor_div
            current = [el]
            cursor_div += dd
    flush()
    return groups


def _apply_eighth_beam_run(
    run: list[tuple[int, list[ET.Element]]],
    order_map: dict[str, int],
) -> None:
    n = len(run)
    if n < 2:
        return
    for i, (_on, grp) in enumerate(run):
        pos = "begin" if i == 0 else ("end" if i == n - 1 else "continue")
        for nel in grp:
            _strip_beam_elements(nel)
            b = ET.Element("beam")
            b.set("number", "1")
            b.text = pos
            nel.append(b)
            _normalize_one_note_children_for_musescore(nel, order_map)


def _apply_16th_beam_run(
    run: list[tuple[int, list[ET.Element]]],
    order_map: dict[str, int],
) -> None:
    """연속 16분: beam1 은 런 전체를 한 가닥(begin/continue/end), beam2 는 2개씩 짝(마지막 홀수는 backward hook)."""
    n = len(run)
    if n < 2:
        return
    for run_idx, (_on, grp) in enumerate(run):
        if run_idx == 0:
            b1 = "begin"
        elif run_idx == n - 1:
            b1 = "end"
        else:
            b1 = "continue"
        if run_idx % 2 == 0:
            if run_idx == n - 1:
                b2 = "backward hook"
            else:
                b2 = "begin"
        else:
            b2 = "end"
        for nel in grp:
            _strip_beam_elements(nel)
            e1 = ET.Element("beam")
            e1.set("number", "1")
            e1.text = b1
            e2 = ET.Element("beam")
            e2.set("number", "2")
            e2.text = b2
            nel.append(e1)
            nel.append(e2)
            _normalize_one_note_children_for_musescore(nel, order_map)


def _strip_beams_struck_notes_in_chunk(chunk: list[ET.Element]) -> None:
    """music21 이 남긴 불완전 빔·훅을 지우고, 아래에서 연속 구간만 다시 단다."""
    for el in chunk:
        if _xm_tag(el.tag) != "note":
            continue
        if el.find("rest") is not None:
            continue
        _strip_beam_elements(el)


def _uniform_beams_voice_chunk(
    chunk: list[ET.Element],
    divisions: int,
    beats_num: int,
    beats_den: int,
    order_map: dict[str, int],
) -> None:
    _strip_beams_struck_notes_in_chunk(chunk)
    groups = _collect_onset_groups_voice_chunk(chunk)
    eighth_d = max(1, int(divisions) // 2)
    six_d = max(1, int(divisions) // 4)
    meas_len_ql = beats_num * 4.0 / beats_den
    meas_end_div = int(round(meas_len_ql * float(divisions)))
    # 4/4에서 8분 8개가 전부 이어지면 읽기 어렵다. 2박-3박(마디 중간)은 무조건 끊는다.
    # (요구사항: 4번째와 5번째 음표는 절대 이어지면 안 됨)
    forced_break_onsets: set[int] = set()
    if beats_num == 4 and beats_den == 4 and meas_end_div > 0:
        forced_break_onsets.add(int(2 * int(divisions)))  # 2박 시작 (4번째 8분 다음)
    i = 0
    while i < len(groups):
        _on0, g0 = groups[i]
        if not g0:
            i += 1
            continue
        prof = _note_beam_rhythm(g0[0], divisions)
        if prof is None:
            i += 1
            continue
        cls, _ = prof
        if i + 1 >= len(groups):
            i += 1
            continue
        run_step = groups[i + 1][0] - groups[i][0]
        if cls == "eighth":
            if run_step != eighth_d:
                i += 1
                continue
        elif cls == "16th":
            # 16분 음표인데 onset 간격이 8분(2칸)이면 스네어+햇 같은 박이 한 칸씩 건너뛰는 패턴 → 1단 빔만(8분과 동일).
            if run_step not in (six_d, eighth_d):
                i += 1
                continue
        else:
            i += 1
            continue

        run: list[tuple[int, list[ET.Element]]] = [groups[i]]
        j = i + 1
        while j < len(groups):
            prev_on, _ = groups[j - 1]
            on_j, gj = groups[j]
            if not gj:
                break
            if forced_break_onsets and int(on_j) in forced_break_onsets:
                break
            pj = _note_beam_rhythm(gj[0], divisions)
            if pj is None or pj[0] != cls:
                break
            if on_j - prev_on != run_step:
                break
            run.append(groups[j])
            j += 1
        if len(run) >= 2:
            if cls == "eighth" or (cls == "16th" and run_step == eighth_d):
                _apply_eighth_beam_run(run, order_map)
            else:
                _apply_16th_beam_run(run, order_map)
        i = j if j > i else i + 1


def uniform_eighth_beams_musicxml(root: ET.Element) -> None:
    """같은 voice 구간(backup 사이)에서 연속 8분·16분 음표의 beam 을 규칙적으로 다시 단다."""
    order_map = {name: i for i, name in enumerate(_NOTE_CHILD_ORDER_MUSESCORE)}
    for part_el in root.findall("part"):
        last_div = 10080
        last_bn, last_bd = 4, 4
        for meas in part_el.findall("measure"):
            div, bn, bd = _meas_div_time_from_measure(
                meas,
                fallback_div=last_div,
                fallback_beats_num=last_bn,
                fallback_beats_den=last_bd,
            )
            last_div, last_bn, last_bd = div, bn, bd
            for chunk in _split_measure_chunks_by_backup(meas):
                _uniform_beams_voice_chunk(chunk, div, bn, bd, order_map)


@dataclass(frozen=True)
class DrumHitRelocation:
    """드럼 타격 1개(또는 코드 멤버 1개)를 다른 마디·박·GM 으로 옮긴다.

    ``musescore_beat`` 는 MuseScore 상태줄의 박 표기(1=첫 박 시작, 1.5=첫 박과 둘째 박 사이)에 맞춘 값이며,
    내부에서는 ``(musescore_beat - 1.0)`` 쿼터 길이 오프셋으로 환산한다.
    """

    src_measure: int
    src_voice: int
    src_gm: int
    dst_measure: int
    dst_voice: int
    dst_gm: int
    src_musescore_beat: float | None = 1.0
    dst_musescore_beat: float = 1.5
    note_type: str | None = "eighth"


def _ql_offset_from_musescore_beat(musescore_beat: float) -> float:
    return float(musescore_beat) - 1.0


def _find_measure_el(part_el: ET.Element, measure_number: int) -> ET.Element | None:
    for meas in part_el.findall("measure"):
        n = meas.get("number")
        if n is not None and str(n).strip().isdigit() and int(str(n).strip()) == int(measure_number):
            return meas
    return None


def _note_voice_int(note_el: ET.Element) -> int | None:
    v = note_el.find("voice")
    if v is None or v.text is None or not str(v.text).strip().isdigit():
        return None
    return int(str(v.text).strip())


def _note_type_text(note_el: ET.Element) -> str | None:
    t = note_el.find("type")
    if t is None or t.text is None:
        return None
    return str(t.text).strip()


def _chunk_note_children_for_voice(measure_el: ET.Element, voice: int) -> list[ET.Element]:
    """backup 으로 나뉜 구간 중 해당 voice 가 나오는 첫 chunk 의 <note> 들(문서 순서)."""
    chunks = _split_measure_chunks_by_backup(measure_el)
    chosen: list[ET.Element] | None = None
    for chunk in chunks:
        notes = [c for c in chunk if _xm_tag(c.tag) == "note" and _note_voice_int(c) == int(voice)]
        if notes:
            chosen = [c for c in chunk if _xm_tag(c.tag) == "note"]
            break
    if chosen is None:
        chosen = [c for c in measure_el if _xm_tag(c.tag) == "note"]
    return chosen


def _timeline_voice_notes(note_children: list[ET.Element], voice: int, divisions: int) -> list[tuple[int, list[ET.Element]]]:
    """(onset_div, 같은 시각의 노트들) — chord 는 한 그룹."""
    out: list[tuple[int, list[ET.Element]]] = []
    cursor = 0
    i = 0
    n = len(note_children)
    while i < n:
        el = note_children[i]
        if _note_voice_int(el) != int(voice):
            i += 1
            continue
        r = el.find("rest")
        d_el = el.find("duration")
        if d_el is None or d_el.text is None or not str(d_el.text).strip().isdigit():
            i += 1
            continue
        dd = int(str(d_el.text).strip())
        if r is not None:
            cursor += dd
            i += 1
            continue
        if el.find("chord") is not None:
            i += 1
            continue
        anchor = cursor
        group = [el]
        i += 1
        while i < n:
            nxt = note_children[i]
            if _note_voice_int(nxt) != int(voice):
                break
            if nxt.find("rest") is not None:
                break
            if nxt.find("chord") is None:
                break
            group.append(nxt)
            i += 1
        out.append((anchor, group))
        cursor += dd
    return out


def _set_instrument_gm(note_el: ET.Element, dst_gm: int) -> None:
    for ins in note_el.findall("instrument"):
        iid = ins.get("id") or ""
        if "-GM" in iid:
            pref = iid.split("-GM", 1)[0]
            ins.set("id", f"{pref}-GM{int(dst_gm)}")
            return
    raise ValueError("instrument id with -GM not found on note")


def _clone_note_for_relocation(template: ET.Element, dst_gm: int, *, as_chord: bool) -> ET.Element:
    el = copy.deepcopy(template)
    el.attrib.pop("default-x", None)
    el.attrib.pop("default-y", None)
    el.attrib.pop("dynamics", None)
    for b in list(el.findall("beam")):
        el.remove(b)
    _remove_chord_elements(el)
    if as_chord:
        _insert_chord_after_instrument(el)
    _set_instrument_gm(el, dst_gm)
    _sync_unpitched_display_and_musescore_y(el, int(dst_gm))
    _apply_drum_head_and_stem(el, int(dst_gm))
    _ensure_staff_one_at_note_end(el)
    return el


def _find_src_note_element(
    measure_el: ET.Element,
    *,
    voice: int,
    src_gm: int,
    divisions: int,
    src_ql: float | None,
    tol_ql: float,
    note_type: str | None,
) -> ET.Element | None:
    notes = _chunk_note_children_for_voice(measure_el, voice)
    for onset_div, group in _timeline_voice_notes(notes, voice, divisions):
        for el in group:
            if _midi_from_instrument_id(el) != int(src_gm):
                continue
            if note_type is not None and _note_type_text(el) != note_type:
                continue
            if src_ql is None:
                return el
            if abs(float(onset_div) / float(divisions) - float(src_ql)) <= float(tol_ql):
                return el
    return None


def _group_has_gm(group: list[ET.Element], gm: int) -> bool:
    return any(_midi_from_instrument_id(x) == int(gm) for x in group)


def _insert_note_after_element(measure_el: ET.Element, after: ET.Element, new_el: ET.Element) -> None:
    children = list(measure_el)
    ix = children.index(after) + 1
    measure_el.insert(ix, new_el)


def _insert_before_backup(measure_el: ET.Element, new_el: ET.Element) -> None:
    for i, ch in enumerate(list(measure_el)):
        if _xm_tag(ch.tag) == "backup":
            measure_el.insert(i, new_el)
            return
    measure_el.append(new_el)


def _split_rest_and_insert_note(
    measure_el: ET.Element,
    *,
    rest_el: ET.Element,
    at_cursor_div: int,
    target_div: int,
    rest_dur: int,
    new_note: ET.Element,
) -> None:
    """rest_el 이 [at_cursor_div, at_cursor_div+rest_dur) 를 덮고 target_div 가 그 안에 있을 때 3분할."""
    d_before = int(target_div - at_cursor_div)
    note_dur_el = new_note.find("duration")
    if note_dur_el is None or note_dur_el.text is None or not str(note_dur_el.text).strip().isdigit():
        raise ValueError("new note needs duration")
    nd = int(str(note_dur_el.text).strip())
    d_after = int(rest_dur - d_before - nd)
    if d_before < 0 or d_after < 0:
        raise ValueError("split rest: invalid geometry")
    voice_el = rest_el.find("voice")
    voice_txt = voice_el.text if voice_el is not None else "1"
    typ_el = rest_el.find("type")
    typ_txt = typ_el.text if typ_el is not None else "quarter"

    def _mk_rest(d: int) -> ET.Element:
        r = ET.Element("note")
        r.set("print-object", "no")
        r.set("print-spacing", "no")
        ET.SubElement(r, "rest")
        ET.SubElement(r, "duration").text = str(d)
        ve = ET.SubElement(r, "voice")
        ve.text = str(voice_txt)
        te = ET.SubElement(r, "type")
        te.text = str(typ_txt)
        return r

    parent = measure_el
    idx = list(parent).index(rest_el)
    parent.remove(rest_el)
    insert_at = idx
    if d_before > 0:
        parent.insert(insert_at, _mk_rest(d_before))
        insert_at += 1
    parent.insert(insert_at, new_note)
    insert_at += 1
    if d_after > 0:
        parent.insert(insert_at, _mk_rest(d_after))


def _relocate_one_hit(
    part_el: ET.Element,
    rel: DrumHitRelocation,
    *,
    tol_ql: float = 0.08,
) -> bool:
    m_src = _find_measure_el(part_el, rel.src_measure)
    m_dst = _find_measure_el(part_el, rel.dst_measure)
    if m_src is None or m_dst is None:
        return False

    div_src = _measure_divisions_from_attributes(m_src, 10080)
    div_dst = _measure_divisions_from_attributes(m_dst, div_src)

    src_ql = None if rel.src_musescore_beat is None else _ql_offset_from_musescore_beat(rel.src_musescore_beat)
    dst_ql = _ql_offset_from_musescore_beat(rel.dst_musescore_beat)
    target_div = int(round(dst_ql * float(div_dst)))

    src_el = _find_src_note_element(
        m_src,
        voice=rel.src_voice,
        src_gm=rel.src_gm,
        divisions=div_src,
        src_ql=src_ql,
        tol_ql=tol_ql,
        note_type=rel.note_type,
    )
    if src_el is None:
        return False

    template = copy.deepcopy(src_el)
    m_src.remove(src_el)

    dst_notes = _chunk_note_children_for_voice(m_dst, rel.dst_voice)
    tol_div = max(1, int(round(tol_ql * float(div_dst))))

    for onset_div, group in _timeline_voice_notes(dst_notes, rel.dst_voice, div_dst):
        if abs(int(onset_div) - int(target_div)) <= tol_div:
            if _group_has_gm(group, rel.dst_gm):
                return True
            anchor = group[0]
            new_el = _clone_note_for_relocation(template, rel.dst_gm, as_chord=True)
            _insert_note_after_element(m_dst, group[-1], new_el)
            return True

    cursor = 0
    for el in list(m_dst):
        if _xm_tag(el.tag) == "backup":
            break
        if _xm_tag(el.tag) != "note":
            continue
        if _note_voice_int(el) != int(rel.dst_voice):
            continue
        r = el.find("rest")
        d_el = el.find("duration")
        if d_el is None or d_el.text is None or not str(d_el.text).strip().isdigit():
            continue
        dd = int(str(d_el.text).strip())
        if r is None:
            chord = el.find("chord") is not None
            if not chord:
                cursor += dd
            continue
        if cursor <= target_div < cursor + dd:
            new_el = _clone_note_for_relocation(template, rel.dst_gm, as_chord=False)
            _split_rest_and_insert_note(
                m_dst,
                rest_el=el,
                at_cursor_div=cursor,
                target_div=target_div,
                rest_dur=dd,
                new_note=new_el,
            )
            return True
        cursor += dd

    new_el = _clone_note_for_relocation(template, rel.dst_gm, as_chord=False)
    if int(rel.dst_voice) == 1:
        _insert_before_backup(m_dst, new_el)
    else:
        m_dst.append(new_el)
    return True


def apply_drum_hit_relocations_musicxml(xml_path: Path, relocations: list[DrumHitRelocation]) -> None:
    """드럼 MusicXML 에서 지정 타격을 제거하고 다른 마디·박에 같은 길이로 삽입한다.

    삽입 위치에 이미 ``dst_gm`` 타격이 있으면 소스만 제거하고 끝낸다(중복 방지).
    처리 후 MuseScore 호환을 위해 노트 자식 순서 정리 및 빔을 다시 단다.
    """
    xml_path = Path(xml_path)
    if not relocations:
        return
    tree = ET.parse(str(xml_path))
    root = tree.getroot()
    for part_el in root.findall("part"):
        for rel in relocations:
            _relocate_one_hit(part_el, rel)
    normalize_musicxml_notes_for_musescore(root)
    uniform_eighth_beams_musicxml(root)
    normalize_musicxml_notes_for_musescore(root)
    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)


def split_dual_voice_drums_xml(xml_path: Path) -> None:
    """킥·탐·플로어 등(_LOW_STEM_VOICE_GMS) vs 그 외 성부를 MuseScore식으로 분리 (backup).

    마디 안에 두 계열이 한 번이라도 있으면 분리한다(동일 onset 에만 묶이면 26절처럼 박이 깨짐).
    """
    xml_path = Path(xml_path)
    tree = ET.parse(str(xml_path))
    root = tree.getroot()

    def _remove_toms_in_voice2(root_el: ET.Element) -> None:
        # 탐 계열(플로어/미드/하이 톰 등). GM 기준.
        tom_gms = {41, 43, 45, 47, 48, 50}
        for part_el in root_el.findall("part"):
            for meas in part_el.findall("measure"):
                for note_el in meas.findall("note"):
                    if note_el.find("rest") is not None:
                        continue
                    v = note_el.find("voice")
                    if v is None or (v.text or "").strip() != "2":
                        continue
                    gm = _midi_from_instrument_id(note_el)
                    if gm is None or int(gm) not in tom_gms:
                        continue
                    _convert_struck_note_to_rest_in_place(note_el, spacing_ghost=False)
    for part_el in root.findall("part"):
        last_div = 10080
        last_bn, last_bd = 4, 4
        for meas in part_el.findall("measure"):
            div, bn, bd = _meas_div_time_from_measure(
                meas,
                fallback_div=last_div,
                fallback_beats_num=last_bn,
                fallback_beats_den=last_bd,
            )
            last_div, last_bn, last_bd = div, bn, bd
            _maybe_reserialize_measure_dual_voice(meas, div, bn, bd)

    # 성부 2(아래 성부)로 밀려 들어온 탐 계열은 rest로 제거한다.
    _remove_toms_in_voice2(root)

    # High Floor Tom(GM43) 은 성부 1 에서도 웬만하면 악보에 찍지 않는다.
    _suppress_high_floor_tom_notes(root)

    # Ride Cymbal 1(GM51) → Closed Hi-Hat(GM42) 일괄 치환
    remap_ride_cymbal_to_closed_hihat_notes(root)

    normalize_musicxml_notes_for_musescore(root)
    uniform_eighth_beams_musicxml(root)
    normalize_musicxml_notes_for_musescore(root)
    tree.write(str(xml_path), encoding="utf-8", xml_declaration=True, default_namespace=None)
