"""정답 MusicXML(.mxl/.musicxml)에서 전사 허용 GM·마디 슬롯 추출 및 정답 대비 후처리.

- ``load_allowed_gms_from_mxl`` / ``load_reference_drums_slots_musicxml``: 정답 구조 로드
- ``prune_events_to_reference_slots`` / ``snap_events_to_reference_onsets``: 전사 이벤트 dict 정리
- ``prune_drum_musicxml_to_reference``: 이미 내보낸 전사 MusicXML에서 불필요 ``<note>`` 제거

`midi-instrument`에 정의된 전체 키트(22음+)가 아니라, **악보에 실제로 찍힌 노트가
참조하는 `midi-unpitched`만** 허용한다. (MuseScore는 키트 정의와 실제 사용 악기가 다름)
"""

from __future__ import annotations

import re
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET


def _local_tag(tag: str) -> str:
    return tag.split("}")[-1] if "}" in tag else tag


def _load_xml_root(path: Path) -> ET.Element:
    path = Path(path)
    if path.suffix.lower() == ".mxl":
        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
            inner = "score.xml" if "score.xml" in names else next((n for n in names if n.endswith(".xml")), None)
            if inner is None:
                raise ValueError(f".mxl 안에 xml 없음: {path}")
            return ET.fromstring(zf.read(inner))
    return ET.parse(str(path)).getroot()


def _kit_defined_gms_from_score_part(score_part: ET.Element) -> tuple[str | None, dict[str, int]]:
    """score-part의 midi-instrument id → midi-unpitched."""
    part_id = score_part.get("id")
    inst_to_gm: dict[str, int] = {}
    for el in score_part:
        if _local_tag(el.tag) != "midi-instrument":
            continue
        iid = el.get("id")
        if not iid:
            continue
        for sub in el:
            if _local_tag(sub.tag) == "midi-unpitched" and sub.text and sub.text.strip().isdigit():
                inst_to_gm[iid] = int(sub.text.strip())
                break
    return part_id, inst_to_gm


def _note_is_rest(note_el: ET.Element) -> bool:
    for ch in note_el:
        if _local_tag(ch.tag) == "rest":
            return True
    return False


def _gms_used_in_part(part_el: ET.Element, inst_to_gm: dict[str, int]) -> set[int]:
    used: set[int] = set()
    for meas in part_el:
        if _local_tag(meas.tag) != "measure":
            continue
        for note_el in meas.iter():
            if _local_tag(note_el.tag) != "note":
                continue
            if _note_is_rest(note_el):
                continue
            for sub in note_el:
                if _local_tag(sub.tag) != "instrument":
                    continue
                ref = sub.get("id")
                if not ref:
                    continue
                gm = inst_to_gm.get(ref)
                if gm is not None:
                    used.add(gm)
                break
    return used


def load_allowed_gms_from_mxl(path: Path) -> frozenset[int]:
    """정답 악보에 **실제로 등장하는** GM(unpitched MIDI)만 허용 집합으로 쓴다.

    노트에서 `<instrument id>`로 역추적할 수 없으면, 예외적으로 키트 정의 전체를 반환한다.
    """
    root = _load_xml_root(Path(path))

    score_part: ET.Element | None = None
    for child in root:
        if _local_tag(child.tag) == "part-list":
            for sp in child:
                if _local_tag(sp.tag) == "score-part":
                    score_part = sp
                    break
        if score_part is not None:
            break
    if score_part is None:
        raise ValueError("part-list / score-part 없음")

    part_id, inst_to_gm = _kit_defined_gms_from_score_part(score_part)
    kit_all = frozenset(inst_to_gm.values())
    if not kit_all:
        raise ValueError("midi-unpitched 없음 (드럼 파트가 아닐 수 있음)")

    used_from_notes: set[int] = set()
    if part_id:
        for child in root:
            if _local_tag(child.tag) != "part":
                continue
            if child.get("id") != part_id:
                continue
            used_from_notes = _gms_used_in_part(child, inst_to_gm)
            break

    if used_from_notes:
        return frozenset(used_from_notes)
    return kit_all


def load_gm_display_positions_from_reference_musicxml(path: Path) -> dict[int, tuple[str, int]]:
    """정답 악보 노트에서 GM(`midi-unpitched`)별 표시 위치(display-step, display-octave)를 학습한다.

    쉼표·반복 등 비타격 노트는 건너뛴다. 같은 GM에 여러 위치가 섞이면 빈도가 높은 쪽을 쓴다.
    """
    root = _load_xml_root(Path(path))

    score_part: ET.Element | None = None
    for child in root:
        if _local_tag(child.tag) == "part-list":
            for sp in child:
                if _local_tag(sp.tag) == "score-part":
                    score_part = sp
                    break
        if score_part is not None:
            break
    if score_part is None:
        raise ValueError("part-list / score-part 없음")

    part_id, inst_to_gm = _kit_defined_gms_from_score_part(score_part)
    if not part_id:
        raise ValueError("score-part id 없음")

    counts: dict[int, Counter[tuple[str, int]]] = defaultdict(Counter)

    for child in root:
        if _local_tag(child.tag) != "part":
            continue
        if child.get("id") != part_id:
            continue
        for meas in child:
            if _local_tag(meas.tag) != "measure":
                continue
            for note_el in meas:
                if _local_tag(note_el.tag) != "note":
                    continue
                if _note_is_rest(note_el):
                    continue
                unp: ET.Element | None = None
                ins_ref: str | None = None
                for sub in note_el:
                    lt = _local_tag(sub.tag)
                    if lt == "unpitched":
                        unp = sub
                    elif lt == "instrument":
                        ins_ref = sub.get("id")
                if unp is None or not ins_ref:
                    continue
                gm = inst_to_gm.get(ins_ref)
                if gm is None:
                    continue
                ds: str | None = None
                octv: int | None = None
                for ch in unp:
                    lt = _local_tag(ch.tag)
                    if lt == "display-step" and ch.text:
                        ds = ch.text.strip()
                    elif lt == "display-octave" and ch.text:
                        t = ch.text.strip()
                        if t.lstrip("-").isdigit():
                            octv = int(t)
                if ds is None or octv is None:
                    continue
                counts[gm][(ds, octv)] += 1
        break

    return {gm: ctr.most_common(1)[0][0] for gm, ctr in counts.items()}


def _split_measure_chunks_by_backup(measure_el: ET.Element) -> list[list[ET.Element]]:
    chunks: list[list[ET.Element]] = []
    cur: list[ET.Element] = []
    for ch in measure_el:
        if _local_tag(ch.tag) == "backup":
            chunks.append(cur)
            cur = []
            continue
        cur.append(ch)
    chunks.append(cur)
    return chunks


def _voice_chunk_drums_slots(
    chunk: list[ET.Element],
    inst_to_gm: dict[str, int],
    divisions: int,
) -> dict[float, set[int]]:
    """단일 backup 구간(예: voice 1 또는 voice 2) 안에서 마디 시작부터 onset.ql 기준 GM 모음."""
    merged: dict[float, set[int]] = defaultdict(set)
    cursor_ql = 0.0
    anchor_ql = 0.0
    div = float(divisions)

    for el in chunk:
        if _local_tag(el.tag) != "note":
            continue
        rest = None
        for sub in el:
            if _local_tag(sub.tag) == "rest":
                rest = sub
                break
        dur_el = el.find("duration")
        if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
            continue
        dd = int(dur_el.text.strip())
        dur_ql = dd / div

        if rest is not None:
            cursor_ql += dur_ql
            continue

        ins_ref: str | None = None
        for sub in el:
            if _local_tag(sub.tag) == "instrument":
                ins_ref = sub.get("id")
                break
        if not ins_ref:
            continue
        gm = inst_to_gm.get(ins_ref)
        if gm is None:
            continue

        chord = el.find("chord") is not None
        if chord:
            onset_ql = anchor_ql
        else:
            anchor_ql = cursor_ql
            onset_ql = cursor_ql
            cursor_ql += dur_ql
        merged[float(onset_ql)].add(gm)

    return merged


def _measure_drums_slots_et(measure_el: ET.Element, inst_to_gm: dict[str, int], divisions: int) -> dict[float, set[int]]:
    """backup 으로 나뉜 성부들을 같은 마디 onset 에 합친다."""
    acc: dict[float, set[int]] = defaultdict(set)
    for chunk in _split_measure_chunks_by_backup(measure_el):
        part = _voice_chunk_drums_slots(chunk, inst_to_gm, divisions)
        for off, gms in part.items():
            acc[off] |= gms
    return acc


def load_reference_drums_slots_musicxml(path: Path) -> dict[int, list[tuple[float, frozenset[int]]]]:
    """정답 드럼 파트에서 (마디 번호 → [(마디 내 onset ql, 동시에 친 GM들), …]) 로 로드.

    MuseScore 내보내기처럼 ``<backup>`` 으로 voice 가 나뉜 경우에도, 같은 박의 타격은 onset 기준으로 GM 집합을 합친다.
    """
    root = _load_xml_root(Path(path))

    score_part: ET.Element | None = None
    for child in root:
        if _local_tag(child.tag) == "part-list":
            for sp in child:
                if _local_tag(sp.tag) == "score-part":
                    score_part = sp
                    break
        if score_part is not None:
            break
    if score_part is None:
        raise ValueError("part-list / score-part 없음")

    part_id, inst_to_gm = _kit_defined_gms_from_score_part(score_part)
    if not part_id:
        raise ValueError("score-part id 없음")

    last_div = 12
    out: dict[int, list[tuple[float, frozenset[int]]]] = {}

    for child in root:
        if _local_tag(child.tag) != "part":
            continue
        if child.get("id") != part_id:
            continue
        for meas in child:
            if _local_tag(meas.tag) != "measure":
                continue
            mn_s = meas.get("number")
            if mn_s is None or not str(mn_s).strip().isdigit():
                continue
            mn = int(mn_s.strip())

            for sub in meas:
                if _local_tag(sub.tag) != "attributes":
                    continue
                for a in sub:
                    if _local_tag(a.tag) == "divisions" and a.text and a.text.strip().isdigit():
                        last_div = int(a.text.strip())
                break

            slots_map = _measure_drums_slots_et(meas, inst_to_gm, last_div)
            if slots_map:
                out[mn] = sorted(((off, frozenset(gs)) for off, gs in slots_map.items()), key=lambda x: x[0])
        break

    return out


_GM_SUFFIX_RE = re.compile(r"-GM(\d+)$")


def nearest_reference_slot(
    off_in_bar: float,
    slots: list[tuple[float, frozenset[int]]],
) -> tuple[float, frozenset[int], float]:
    """마디 내 ql 오프셋에 가장 가까운 정답 슬롯 (ql, GM 집합, 거리)."""
    best_off, best_gms = slots[0][0], slots[0][1]
    best_d = abs(off_in_bar - best_off)
    for off_r, gms in slots[1:]:
        d = abs(off_in_bar - off_r)
        if d < best_d:
            best_d = d
            best_off = off_r
            best_gms = gms
    return best_off, best_gms, best_d


def prune_events_to_reference_slots(
    events: dict[float, list[int]],
    ref_slots: dict[int, list[tuple[float, frozenset[int]]]],
    *,
    tol_ql: float,
) -> None:
    """정답 슬롯에 없는 시각·정답에 없는 GM 타격을 이벤트 dict 에서 제거한다(제자리 수정)."""
    for q in list(events.keys()):
        bar_idx = int(q // 4.0)
        meas_no = bar_idx + 1
        off_in_bar = float(q - bar_idx * 4.0)
        slots = ref_slots.get(meas_no)
        if not slots:
            events.pop(q, None)
            continue
        _off_r, gms_ref, dist = nearest_reference_slot(off_in_bar, slots)
        if dist > tol_ql:
            events.pop(q, None)
            continue
        new_ps = [p for p in events[q] if p in gms_ref]
        if not new_ps:
            events.pop(q, None)
            continue
        seen: set[int] = set()
        dedup: list[int] = []
        for p in new_ps:
            if p not in seen:
                seen.add(p)
                dedup.append(p)
        events[q] = dedup


def snap_events_to_reference_onsets(
    events: dict[float, list[int]],
    ref_slots: dict[int, list[tuple[float, frozenset[int]]]],
    *,
    tol_ql: float,
) -> None:
    """필터 통과한 타격을 정답 onset(마디 내 ql)로 모은다."""
    staged: dict[float, list[int]] = {}
    for q, ps in list(events.items()):
        bar_idx = int(q // 4.0)
        meas_no = bar_idx + 1
        off_in_bar = float(q - bar_idx * 4.0)
        slots = ref_slots.get(meas_no)
        if not slots:
            continue
        off_r, _gms, dist = nearest_reference_slot(off_in_bar, slots)
        if dist > tol_ql:
            continue
        q_snap = float(bar_idx * 4.0 + off_r)
        tgt = staged.setdefault(q_snap, [])
        for p in ps:
            if p not in tgt:
                tgt.append(p)
    events.clear()
    events.update(staged)


def overwrite_touched_measures_with_reference_slots(
    events: dict[float, list[int]],
    ref_slots: dict[int, list[tuple[float, frozenset[int]]]],
) -> None:
    """전사 이벤트가 남아 있는 마디를 정답 슬롯·GM 전체로 덮어쓴다."""
    touched_mn = {int(q // 4.0) + 1 for q in events}
    new_ev: dict[float, list[int]] = {}
    for mn in touched_mn:
        slots = ref_slots.get(mn)
        if not slots:
            continue
        bi = mn - 1
        for off_r, gms in slots:
            new_ev[float(bi * 4 + off_r)] = sorted(gms)
    events.clear()
    events.update(new_ev)


def apply_reference_prune_to_events(
    events: dict[float, list[int]],
    reference_mxl_or_xml: Path,
    *,
    tol_ql: float = 0.28,
    snap_onsets: bool = True,
    overwrite_touched_measures: bool = False,
) -> None:
    """정답 경로를 로드해 전사 이벤트에 슬롯 기반 제거·선택적 스냅·덮어쓰기를 적용한다."""
    ref_slots = load_reference_drums_slots_musicxml(Path(reference_mxl_or_xml))
    if not ref_slots:
        return
    prune_events_to_reference_slots(events, ref_slots, tol_ql=tol_ql)
    if snap_onsets:
        snap_events_to_reference_onsets(events, ref_slots, tol_ql=tol_ql)
    if overwrite_touched_measures:
        overwrite_touched_measures_with_reference_slots(events, ref_slots)


def _gm_from_note_element(note_el: ET.Element, inst_to_gm: dict[str, int]) -> int | None:
    for sub in note_el:
        if _local_tag(sub.tag) != "instrument":
            continue
        iid = sub.get("id") or ""
        gm = inst_to_gm.get(iid)
        if gm is not None:
            return gm
        m = _GM_SUFFIX_RE.search(iid)
        if m:
            return int(m.group(1))
        return None
    return None


def _voice_chunk_drums_onset_note_pairs(
    chunk: list[ET.Element],
    inst_to_gm: dict[str, int],
    divisions: int,
) -> dict[float, list[tuple[int, ET.Element]]]:
    merged: dict[float, list[tuple[int, ET.Element]]] = defaultdict(list)
    cursor_ql = 0.0
    anchor_ql = 0.0
    div = float(divisions)

    for el in chunk:
        if _local_tag(el.tag) != "note":
            continue
        rest = None
        for sub in el:
            if _local_tag(sub.tag) == "rest":
                rest = sub
                break
        dur_el = el.find("duration")
        if dur_el is None or dur_el.text is None or not dur_el.text.strip().isdigit():
            continue
        dd = int(dur_el.text.strip())
        dur_ql = dd / div

        if rest is not None:
            cursor_ql += dur_ql
            continue

        gm = _gm_from_note_element(el, inst_to_gm)
        if gm is None:
            continue

        chord = el.find("chord") is not None
        if chord:
            onset_ql = anchor_ql
        else:
            anchor_ql = cursor_ql
            onset_ql = cursor_ql
            cursor_ql += dur_ql
        merged[float(onset_ql)].append((gm, el))

    return merged


def _measure_onset_note_pairs(
    measure_el: ET.Element,
    inst_to_gm: dict[str, int],
    divisions: int,
) -> dict[float, list[tuple[int, ET.Element]]]:
    acc: dict[float, list[tuple[int, ET.Element]]] = defaultdict(list)
    for chunk in _split_measure_chunks_by_backup(measure_el):
        part = _voice_chunk_drums_onset_note_pairs(chunk, inst_to_gm, divisions)
        for off, pairs in part.items():
            acc[off].extend(pairs)
    return acc


def prune_drum_musicxml_to_reference(
    transcribed_musicxml: Path,
    reference_mxl_or_xml: Path,
    *,
    tol_ql: float = 0.28,
    output_path: Path | None = None,
) -> Path:
    """전사 MusicXML에서 정답(.mxl/.musicxml)에 없는 타격 노트만 제거한다.

    - 정답에 해당 마디 번호가 없으면 그 마디는 건드리지 않는다.
    - 마디 내 onset 이 정답 어떤 슬롯과도 ``tol_ql`` 밖이면 해당 onset 의 타격 노트를 모두 제거한다.
    - 그 외에는 정답 슬롯 GM 집합에 포함되지 않는 GM 만 제거한다(코드의 한 성부만 지우는 식).
    """
    ref_slots = load_reference_drums_slots_musicxml(Path(reference_mxl_or_xml))
    if not ref_slots:
        raise ValueError("정답에서 드럼 슬롯을 읽지 못했습니다.")

    path = Path(transcribed_musicxml)
    root = _load_xml_root(path)

    score_part: ET.Element | None = None
    for child in root:
        if _local_tag(child.tag) == "part-list":
            for sp in child:
                if _local_tag(sp.tag) == "score-part":
                    score_part = sp
                    break
        if score_part is not None:
            break
    if score_part is None:
        raise ValueError("part-list / score-part 없음 (전사 파일)")

    part_id, inst_to_gm = _kit_defined_gms_from_score_part(score_part)
    if not part_id:
        raise ValueError("score-part id 없음 (전사 파일)")

    out_part: ET.Element | None = None
    for child in root:
        if _local_tag(child.tag) != "part":
            continue
        if child.get("id") == part_id:
            out_part = child
            break
    if out_part is None:
        raise ValueError("드럼 part id 와 일치하는 part 없음")

    last_div = 12
    for meas in out_part:
        if _local_tag(meas.tag) != "measure":
            continue
        mn_s = meas.get("number")
        if mn_s is None or not str(mn_s).strip().isdigit():
            continue
        mn = int(str(mn_s).strip())

        for sub in meas:
            if _local_tag(sub.tag) != "attributes":
                continue
            for a in sub:
                if _local_tag(a.tag) == "divisions" and a.text and a.text.strip().isdigit():
                    last_div = int(a.text.strip())
            break

        row = ref_slots.get(mn)
        if not row:
            continue

        onset_pairs = _measure_onset_note_pairs(meas, inst_to_gm, last_div)
        to_remove: set[ET.Element] = set()
        for off_ql, pairs in onset_pairs.items():
            _off_r, gms_ref, dist = nearest_reference_slot(off_ql, row)
            if dist > tol_ql:
                for _gm, nel in pairs:
                    to_remove.add(nel)
            else:
                for gm, nel in pairs:
                    if gm not in gms_ref:
                        to_remove.add(nel)

        for ch in list(meas):
            if ch in to_remove:
                meas.remove(ch)

    dest = Path(output_path) if output_path is not None else path
    dest.parent.mkdir(parents=True, exist_ok=True)
    tree = ET.ElementTree(root)
    tree.write(str(dest), encoding="utf-8", xml_declaration=True, default_namespace=None)
    return dest
