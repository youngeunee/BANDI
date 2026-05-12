from __future__ import annotations

from pathlib import Path
import xml.etree.ElementTree as ET


def _local(tag: str) -> str:
    return tag.rpartition("}")[2] or tag


def export_single_part_musicxml(
    reference_musicxml_path: Path,
    out_musicxml_path: Path,
    *,
    part_id: str,
    work_title: str | None = None,
) -> Path:
    """레퍼런스 MusicXML에서 특정 파트만 추출해 단독 MusicXML로 저장한다.

    목적: `happy_answer_guitar_melody_drum.musicxml` 같은 정답/편곡 악보에서
    코드(리듬) 기타 파트(P2 등)를 그대로 분리해 Guitar2로 사용.
    """
    reference_musicxml_path = Path(reference_musicxml_path)
    out_musicxml_path = Path(out_musicxml_path)
    out_musicxml_path.parent.mkdir(parents=True, exist_ok=True)

    tree = ET.parse(str(reference_musicxml_path))
    root = tree.getroot()

    part_list = None
    for el in list(root):
        if _local(el.tag) == "part-list":
            part_list = el
            break
    if part_list is None:
        raise ValueError("part-list를 찾을 수 없습니다.")

    score_part = None
    for sp in list(part_list):
        if _local(sp.tag) == "score-part" and sp.get("id") == part_id:
            score_part = sp
            break
    if score_part is None:
        raise ValueError(f"score-part id={part_id!r} 를 찾을 수 없습니다.")

    part = None
    for p in list(root):
        if _local(p.tag) == "part" and p.get("id") == part_id:
            part = p
            break
    if part is None:
        raise ValueError(f"part id={part_id!r} 를 찾을 수 없습니다.")

    # 새 score-partwise 생성
    out_root = ET.Element(root.tag, root.attrib)

    # metadata: work-title만 간단히 조정(있으면)
    wt = work_title
    if wt:
        work = ET.SubElement(out_root, "work")
        ET.SubElement(work, "work-title").text = wt

    out_part_list = ET.SubElement(out_root, "part-list")
    out_part_list.append(score_part)
    out_root.append(part)

    ET.ElementTree(out_root).write(
        str(out_musicxml_path), encoding="utf-8", xml_declaration=True
    )
    return out_musicxml_path

