from __future__ import annotations

from collections import defaultdict
from pathlib import Path
import xml.etree.ElementTree as ET

import pretty_midi
from music21 import chord as m21chord
from music21 import clef, converter, instrument, meter, metadata, note, stream, tempo as m21tempo
from music21 import pitch as m21pitch

# MusicXML 기타 줄 번호: 1 = 가느다란 1번줄(E4), 6 = 굵은 6번줄(E2)
_OPEN_MIDI_BY_STRING: dict[int, int] = {1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40}

# TAB 스태프 staff-tuning (MuseScore 호환):
# line 1 = 아랫줄(낮은 E2, 6번줄) … line 6 = 윗줄(높은 E4, 1번줄)
_TAB_STAFF_TUNINGS: tuple[tuple[int, str, int], ...] = (
    (1, "E", 2),
    (2, "A", 2),
    (3, "D", 3),
    (4, "G", 3),
    (5, "B", 3),
    (6, "E", 4),
)

# 멜로디를 기타 넥 안에서 반복 옥타브 접기(참고 악보처럼 중·저음 포지션 선호)
_DEFAULT_MELODY_MIDI_LOW = 50   # D3
_DEFAULT_MELODY_MIDI_HIGH = 77  # F5


def _fold_melody_octave(midi_note: int, low: int, high: int) -> int:
    x = int(midi_note)
    while x > high:
        x -= 12
    while x < low:
        x += 12
    return x


def _fit_playable_range(midi_note: int) -> int:
    """표준 기타(프렛 0~24)에서 낼 수 있게 최소한으로 옥타브 이동.

    - 최저: 6번줄 개방 E2 = 40
    - 최고: 1번줄 24프렛 = 64 + 24 = 88
    """
    x = int(midi_note)
    while x > 88:
        x -= 12
    while x < 40:
        x += 12
    return x


def _snap_events_to_grid(
    items: list[tuple[float, float, list[int]]],
    *,
    grid_ql: float,
    total_ql: float,
) -> list[tuple[float, float, list[int]]]:
    """온셋을 특정 격자(예: 8분=0.5QL)에 강제해 기타 리프처럼 단순화한다."""
    if not items or grid_ql <= 1e-9:
        return items
    snapped: list[tuple[float, float, list[int]]] = []
    for qs, dur, pits in items:
        s = round(qs / grid_ql) * grid_ql
        s = max(0.0, min(total_ql, s))
        snapped.append((s, dur, pits))
    snapped.sort(key=lambda x: x[0])

    out: list[tuple[float, float, list[int]]] = []
    for i, (qs, dur, pits) in enumerate(snapped):
        next_q = snapped[i + 1][0] if i + 1 < len(snapped) else total_ql
        room = max(0.0, next_q - qs)
        want = max(dur, grid_ql)
        new_dur = min(want, room)
        if new_dur > 1e-9 and (not out or qs - out[-1][0] >= grid_ql - 1e-9):
            out.append((qs, new_dur, pits))
    return out


def _merge_adjacent_same_pitch(
    items: list[tuple[float, float, list[int]]],
) -> list[tuple[float, float, list[int]]]:
    """양자화 후 붙어 있는 동일 음을 한 음표로 합친다(짧은 타격·떨림 완화)."""
    if not items:
        return []
    out: list[tuple[float, float, list[int]]] = []
    for qs, dur, pits in items:
        if (
            out
            and len(out[-1][2]) == 1
            and len(pits) == 1
            and out[-1][2][0] == pits[0]
            and abs(qs - (out[-1][0] + out[-1][1])) < 1e-6
        ):
            pqs, pdur, pp = out[-1]
            out[-1] = (pqs, pdur + dur, pp)
        else:
            out.append((qs, dur, pits))
    return out


def _apply_min_note_length(
    items: list[tuple[float, float, list[int]]],
    min_dur: float,
    total_ql: float,
) -> list[tuple[float, float, list[int]]]:
    """너무 짧은 음을 격자에 맞춰 최소 길이까지 늘린다(다음 onset 전까지만)."""
    if min_dur <= 1e-9 or not items:
        return items
    out: list[tuple[float, float, list[int]]] = []
    for i, (qs, dur, pits) in enumerate(items):
        next_q = items[i + 1][0] if i + 1 < len(items) else total_ql
        room = max(0.0, next_q - qs)
        new_dur = min(max(dur, min_dur), room)
        if new_dur > 1e-9:
            out.append((qs, new_dur, pits))
    return out


def _smooth_string_fret(
    midi_note: int,
    prev: tuple[int, int] | None,
    *,
    prefer_max_fret: int = 17,
    same_string_streak: int = 0,
    max_fret: int = 20,
) -> tuple[int, int]:
    """단선 멜로디: 이전 운지에서 줄·프렛 이동이 작은 후보를 고른다."""
    candidates: list[tuple[int, int]] = []
    for s in range(1, 7):
        o = _OPEN_MIDI_BY_STRING[s]
        f = midi_note - o
        if 0 <= f <= int(max_fret):
            candidates.append((s, f))
    if not candidates:
        for s in range(1, 7):
            o = _OPEN_MIDI_BY_STRING[s]
            candidates.append((s, max(0, min(int(max_fret), midi_note - o))))

    def score(sf: tuple[int, int]) -> tuple[float, int, int]:
        s_num, fr = sf
        stretch = max(0, fr - prefer_max_fret) * 0.35
        if prev is None:
            return (float(fr) + stretch, s_num, fr)
        ps, pf = prev
        # 줄 이동을 과하게 벌 주면 한 줄에만 고착된다.
        # 대신 같은 줄이 너무 오래 반복되면(리프가 아닌 구간) 약한 패널티를 준다.
        # 기타 연주는 보통 "프렛 큰 점프"가 "줄 이동"보다 피로도가 크다.
        # 그래서 프렛 이동을 더 비싸게, 줄 이동을 더 싸게 둔다.
        w_fret_jump = 1.65
        w_string = 0.65
        w_abs_fret = 0.04
        streak_pen = 0.0
        if s_num == ps and same_string_streak >= 4:
            streak_pen = (same_string_streak - 3) * 0.9
        move = (
            w_fret_jump * abs(fr - pf)
            + w_string * abs(s_num - ps)
            + w_abs_fret * fr
            + streak_pen
        )
        return (move + stretch, s_num, fr)

    return min(candidates, key=score)


def melody_midi_to_guitar_musicxml(
    midi_path: Path,
    musicxml_out: Path,
    *,
    tempo_bpm: float,
    drum_musicxml_path: Path | None = None,
    beat_division: int = 4,
    monophonic_onset: bool = True,
    guitar_friendly: bool = True,
    fold_octave: bool = False,
    melody_midi_low: int = _DEFAULT_MELODY_MIDI_LOW,
    melody_midi_high: int = _DEFAULT_MELODY_MIDI_HIGH,
    prefer_max_fret: int = 17,
    max_fret: int = 24,
    rhythm_grid_ql: float = 0.5,
    merge_same_pitch: bool = False,
) -> Path:
    """Basic Pitch MIDI를 드럼 MusicXML 마디에 맞춘 뒤 TAB(6줄) 단일 스태프로 내보낸다.

    TAB 음표는 MusicXML 후처리로 줄·프렛을 채운다(코드 화음 지원).
    ``guitar_friendly`` 가 True 이면 옥타브 접기·동일음 병합·최소 음 길이·연속 운지
    스무딩을 적용해 사람이 치기 쉬운 타브에 가깝게 만든다.
    """
    midi_path = Path(midi_path)
    musicxml_out = Path(musicxml_out)
    musicxml_out.parent.mkdir(parents=True, exist_ok=True)
    if drum_musicxml_path is not None and Path(drum_musicxml_path).is_file():
        _guitar_xml_from_drum_template(
            midi_path,
            musicxml_out,
            tempo_bpm=float(tempo_bpm),
            drum_musicxml_path=Path(drum_musicxml_path),
            beat_division=int(beat_division),
            monophonic_onset=bool(monophonic_onset),
            guitar_friendly=bool(guitar_friendly),
            fold_octave=bool(fold_octave),
            melody_midi_low=int(melody_midi_low),
            melody_midi_high=int(melody_midi_high),
            prefer_max_fret=int(prefer_max_fret),
            max_fret=int(max_fret),
            rhythm_grid_ql=float(rhythm_grid_ql),
            merge_same_pitch=bool(merge_same_pitch),
        )
        return musicxml_out
    _guitar_xml_simple(midi_path, musicxml_out, tempo_bpm=float(tempo_bpm))
    return musicxml_out


def _guitar_xml_simple(midi_path: Path, musicxml_out: Path, *, tempo_bpm: float) -> None:
    score = converter.parse(str(midi_path))
    score.insert(0, m21tempo.MetronomeMark(number=float(tempo_bpm)))
    for part in score.parts:
        found = False
        for ins in part.recurse().getElementsByClass(instrument.Instrument):
            ins.instrumentName = "Electric Guitar"
            ins.midiProgram = 28
            found = True
        if not found:
            ig = instrument.ElectricGuitar()
            ig.midiProgram = 28
            ig.instrumentName = "Electric Guitar"
            part.insert(0, ig)
    score.write("musicxml", fp=str(musicxml_out), makeNotation=True)


def _assign_strings_frets(pitches: list[int]) -> list[tuple[int, int]]:
    """같은 시점 화음용: 줄은 겹치지 않게, 낮은 프렛 우선."""
    order = sorted(range(len(pitches)), key=lambda i: -pitches[i])
    used: set[int] = set()
    out: list[tuple[int, int]] = [(1, 0)] * len(pitches)
    for idx in order:
        p = pitches[idx]
        best: tuple[int, int] | None = None
        for s in range(1, 7):
            if s in used:
                continue
            o = _OPEN_MIDI_BY_STRING[s]
            f = p - o
            if 0 <= f <= 24 and (best is None or f < best[1] or (f == best[1] and s < best[0])):
                best = (s, f)
        if best is None:
            for s in range(1, 7):
                if s in used:
                    continue
                o = _OPEN_MIDI_BY_STRING[s]
                best = (s, max(0, min(24, p - o)))
                break
        if best is None:
            best = (3, max(0, min(24, p - _OPEN_MIDI_BY_STRING[3])))
        used.add(best[0])
        out[idx] = best
    return out


def _pitch_element_to_midi(pitch_el: ET.Element) -> int:
    step = pitch_el.findtext("step", default="C")
    oct_s = pitch_el.findtext("octave", default="4")
    octave = int(oct_s)
    alter_el = pitch_el.find("alter")
    alter = int(alter_el.text) if alter_el is not None and alter_el.text else 0
    acc = {0: "", 1: "#", -1: "b", 2: "##", -2: "bb"}.get(alter, "")
    ps = step + acc + str(octave)
    return int(m21pitch.Pitch(ps).midi)


def _local_tag(tag: str) -> str:
    return tag.rpartition("}")[2] or tag


def _part_has_two_staves(root: ET.Element) -> bool:
    """첫 마디 attributes의 <staves> 값으로 이중 스태프 여부 판별."""
    for part in root.iter():
        if _local_tag(part.tag) != "part":
            continue
        for measure in part:
            if _local_tag(measure.tag) != "measure":
                continue
            for el in measure:
                if _local_tag(el.tag) != "attributes":
                    continue
                st = el.find("staves")
                return st is not None and (st.text or "").strip() == "2"
            break
        break
    return False


def _inject_tab_fret_technicals(
    path: Path,
    *,
    use_smooth_fingering: bool = True,
    prefer_max_fret: int = 17,
    max_fret: int = 20,
) -> None:
    tree = ET.parse(str(path))
    root = tree.getroot()
    dual_staff = _part_has_two_staves(root)
    for part in root.iter():
        if _local_tag(part.tag) != "part":
            continue
        prev_sf: tuple[int, int] | None = None
        same_string_streak = 0
        for measure in part:
            if _local_tag(measure.tag) != "measure":
                continue
            tab_notes: list[ET.Element] = []
            for el in measure:
                if _local_tag(el.tag) != "note":
                    continue
                if el.find("rest") is not None:
                    continue
                st = el.find("staff")
                stn = (st.text or "").strip() if st is not None else ""
                if dual_staff:
                    if stn != "2":
                        continue
                else:
                    if stn == "2":
                        continue
                    if stn not in ("", "1"):
                        continue
                tab_notes.append(el)
            i = 0
            while i < len(tab_notes):
                group = [tab_notes[i]]
                i += 1
                while i < len(tab_notes) and tab_notes[i].find("chord") is not None:
                    group.append(tab_notes[i])
                    i += 1
                mids: list[int] = []
                for ne in group:
                    pe = ne.find("pitch")
                    if pe is None:
                        continue
                    mids.append(_pitch_element_to_midi(pe))
                if not mids:
                    continue
                if len(mids) != len(group):
                    continue
                if len(mids) == 1 and use_smooth_fingering:
                    s_fr = _smooth_string_fret(
                        mids[0],
                        prev_sf,
                        prefer_max_fret=prefer_max_fret,
                        same_string_streak=same_string_streak,
                        max_fret=max_fret,
                    )
                    if prev_sf is not None and s_fr[0] == prev_sf[0]:
                        same_string_streak += 1
                    else:
                        same_string_streak = 0
                    prev_sf = s_fr
                    _set_note_string_fret(group[0], s_fr[0], s_fr[1])
                else:
                    assigned = _assign_strings_frets(mids)
                    for ne, (s_num, fr) in zip(group, assigned, strict=True):
                        _set_note_string_fret(ne, s_num, fr)
                    if use_smooth_fingering and mids:
                        imax = max(range(len(mids)), key=lambda i: mids[i])
                        prev_sf = assigned[imax]
                        same_string_streak = 0
    tree.write(str(path), encoding="utf-8", xml_declaration=True)


def _set_note_string_fret(note_el: ET.Element, string_num: int, fret_num: int) -> None:
    """MusicXML note 자식 순서를 지킨다: … stem, staff, beam, notations, lyric.

    notations를 type 뒤에 두면 MuseScore가 technical을 무시하고 잘못된 자동 타브를 그린다.
    """
    for old in [c for c in list(note_el) if _local_tag(c.tag) == "notations"]:
        note_el.remove(old)
    notations = ET.Element("notations")
    technical = ET.SubElement(notations, "technical")
    ET.SubElement(technical, "string").text = str(string_num)
    ET.SubElement(technical, "fret").text = str(fret_num)
    children = list(note_el)
    insert_at = len(children)
    for i, child in enumerate(children):
        if _local_tag(child.tag) in ("lyric", "play"):
            insert_at = i
            break
    note_el.insert(insert_at, notations)


def _ensure_tab_staff_tuning(path: Path) -> None:
    """첫 마디 attributes에 TAB 스태프 조율·줄 수를 명시한다(단일 스태프=1, 이중=TAB 줄)."""
    tree = ET.parse(str(path))
    root = tree.getroot()
    dual = _part_has_two_staves(root)
    for part in root.iter():
        if _local_tag(part.tag) != "part":
            continue
        m1 = None
        for measure in part:
            if _local_tag(measure.tag) == "measure" and measure.get("number") == "1":
                m1 = measure
                break
        if m1 is None:
            continue
        attrs = None
        for el in m1:
            if _local_tag(el.tag) == "attributes":
                attrs = el
                break
        if attrs is None:
            break
        # music21이 기존 staff-details를 내보내는 경우가 있어 전부 제거 후 다시 삽입
        for sd in [c for c in list(attrs) if _local_tag(c.tag) == "staff-details"]:
            attrs.remove(sd)
        insert_at = 0
        for i, child in enumerate(list(attrs)):
            if _local_tag(child.tag) == "clef":
                insert_at = i + 1
        sd = ET.Element("staff-details")
        # MuseScore가 단일 TAB에서 number 속성을 가진 staff-details를 이상하게 해석하는 케이스가 있어,
        # 단일 스태프는 number를 생략하고(정답 XML과 동일), 이중 스태프만 number를 명시한다.
        if dual:
            sd.set("number", "2")
        ET.SubElement(sd, "staff-lines").text = "6"
        for line, step, octv in _TAB_STAFF_TUNINGS:
            st = ET.SubElement(sd, "staff-tuning")
            st.set("line", str(line))
            ET.SubElement(st, "tuning-step").text = step
            ET.SubElement(st, "tuning-octave").text = str(octv)
        attrs.insert(insert_at, sd)
        break
    tree.write(str(path), encoding="utf-8", xml_declaration=True)


def _guitar_xml_from_drum_template(
    midi_path: Path,
    musicxml_out: Path,
    *,
    tempo_bpm: float,
    drum_musicxml_path: Path,
    beat_division: int,
    monophonic_onset: bool = True,
    guitar_friendly: bool = True,
    fold_octave: bool = False,
    melody_midi_low: int = _DEFAULT_MELODY_MIDI_LOW,
    melody_midi_high: int = _DEFAULT_MELODY_MIDI_HIGH,
    prefer_max_fret: int = 17,
    max_fret: int = 24,
    rhythm_grid_ql: float = 0.5,
    merge_same_pitch: bool = False,
) -> None:
    step = 1.0 / float(max(1, beat_division))
    quarter_sec = 60.0 / float(tempo_bpm)

    pm = pretty_midi.PrettyMIDI(str(midi_path))
    raw: list[tuple[float, float, int]] = []
    for inst in pm.instruments:
        if inst.is_drum:
            continue
        for nn in inst.notes:
            raw.append((float(nn.start), float(nn.end), int(nn.pitch)))

    def ql_from_sec(t: float) -> float:
        return t / quarter_sec

    def q_snap(q: float) -> float:
        return round(q / step) * step

    by_onset: dict[float, list[tuple[float, int]]] = defaultdict(list)
    for t0, t1, p in raw:
        qs = q_snap(ql_from_sec(t0))
        qe = q_snap(ql_from_sec(t1))
        if qe <= qs:
            qe = qs + step
        by_onset[qs].append((qe, p))

    events: list[tuple[float, float, list[int]]] = []
    for qs in sorted(by_onset.keys()):
        pairs = by_onset[qs]
        if monophonic_onset:
            # 보컬 Basic Pitch 는 같은 시점에 멀리 떨어진 피치가 겹치는 경우가 많다.
            # 화음으로 붙이면 청각적으로 깨지므로, 한 음만 남긴다(가장 높은 음 = 멜로디 선).
            best_pitch = max(int(p) for _, p in pairs)
            ends_for = [float(e) for e, p in pairs if int(p) == best_pitch]
            qe = max(ends_for) if ends_for else pairs[0][0]
            pitches_list = [best_pitch]
        else:
            ends, pitches = zip(*pairs, strict=True)
            qe = max(ends)
            pitches_list = sorted({int(p) for p in pitches})
        # pitch는 유지한다. 단, 기타에서 낼 수 없는 극단값만 최소한으로 옥타브 보정한다.
        pitches_list = [_fit_playable_range(p) for p in pitches_list]
        if guitar_friendly and fold_octave:
            pitches_list = [_fold_melody_octave(p, melody_midi_low, melody_midi_high) for p in pitches_list]
        if qe <= qs:
            qe = qs + step
        events.append((qs, qe, pitches_list))

    events.sort(key=lambda x: x[0])
    trimmed: list[tuple[float, float, list[int]]] = []
    for i, (qs, qe_abs, pitches) in enumerate(events):
        if i + 1 < len(events):
            nqs = events[i + 1][0]
            if nqs < qe_abs:
                qe_abs = nqs
        if qe_abs <= qs:
            qe_abs = qs + step
        trimmed.append((qs, qe_abs - qs, pitches))

    drum_score = converter.parse(str(drum_musicxml_path))
    drum_part = drum_score.parts[0]
    template_measures = list(drum_part.getElementsByClass(stream.Measure))
    bar_lens: list[float] = [float(m.barDuration.quarterLength) for m in template_measures]
    total_ql = sum(bar_lens)

    if guitar_friendly:
        # 1) 8분(0.5QL) 격자로 단순화(정답 악보 리프감)
        trimmed = _snap_events_to_grid(trimmed, grid_ql=float(rhythm_grid_ql), total_ql=total_ql)
        # 2) 같은 음 병합은 필요할 때만(기본 OFF: 피킹 느낌 보존)
        if merge_same_pitch:
            trimmed = _merge_adjacent_same_pitch(trimmed)
        # 3) 너무 짧은 음은 최소 길이까지 늘리기(다음 onset 전까지만)
        min_note = max(float(rhythm_grid_ql), 0.5)
        trimmed = _apply_min_note_length(trimmed, min_note, total_ql=total_ql)
    measure_starts: list[float] = []
    acc = 0.0
    for bl in bar_lens:
        measure_starts.append(acc)
        acc += bl

    guitar_tab = stream.PartStaff()
    gtr = instrument.ElectricGuitar()
    gtr.midiProgram = 28
    gtr.instrumentName = "Electric Guitar"
    guitar_tab.insert(0, gtr)

    for tmpl_m in template_measures:
        m = stream.Measure(number=int(tmpl_m.number))
        ts = tmpl_m.timeSignature
        if ts is not None:
            m.insert(0, meter.TimeSignature(ts.ratioString))
        if int(tmpl_m.number) == 1:
            m.insert(0, clef.TabClef())
            m.insert(0, m21tempo.MetronomeMark(number=float(tempo_bpm)))
        guitar_tab.append(m)

    dest_measures = list(guitar_tab.getElementsByClass(stream.Measure))

    def _measure_index_at(global_ql: float) -> int | None:
        for j in range(len(measure_starts)):
            a = measure_starts[j]
            b = a + bar_lens[j]
            if a - 1e-9 <= global_ql < b - 1e-9:
                return j
        return None

    def _insert_event(qs0: float, dur0: float, pitches: list[int]) -> None:
        if qs0 >= total_ql - 1e-6:
            return
        remaining = min(dur0, total_ql - qs0)
        note_qs = qs0
        while remaining > 1e-9 and note_qs < total_ql - 1e-9:
            mi = _measure_index_at(note_qs)
            if mi is None:
                break
            bar_start = measure_starts[mi]
            bar_end = bar_start + bar_lens[mi]
            local = note_qs - bar_start
            max_piece = bar_end - note_qs
            piece = min(remaining, max_piece)
            if piece < 1e-9:
                break
            m_dest = dest_measures[mi]
            if len(pitches) == 1:
                n = note.Note(midi=pitches[0])
                n.quarterLength = piece
                m_dest.insert(local, n)
            else:
                c = m21chord.Chord([note.Note(midi=p) for p in pitches])
                c.quarterLength = piece
                m_dest.insert(local, c)
            note_qs += piece
            remaining -= piece

    for qs0, dur0, pitches in trimmed:
        _insert_event(qs0, dur0, pitches)

    out_score = stream.Score()
    out_score.insert(0, metadata.Metadata(title="Electric Guitar (TAB)"))
    out_score.insert(0, guitar_tab)
    out_score.write("musicxml", fp=str(musicxml_out), makeNotation=True)
    _inject_tab_fret_technicals(
        musicxml_out,
        use_smooth_fingering=guitar_friendly,
        prefer_max_fret=prefer_max_fret,
        max_fret=max_fret,
    )
    _ensure_tab_staff_tuning(musicxml_out)
