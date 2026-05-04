"""정답 MusicXML(.mxl/.musicxml)에서 드럼셋에 정의된 GM 번호(허용 목록) 추출."""

from __future__ import annotations

import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


def _local_tag(tag: str) -> str:
    return tag.split("}")[-1] if "}" in tag else tag


def load_allowed_gms_from_mxl(path: Path) -> frozenset[int]:
    """MuseScore 드럼 파트: `score-part` 안 `midi-instrument` 의 `midi-unpitched` 값 집합."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(str(path))

    if path.suffix.lower() == ".mxl":
        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
            inner = "score.xml" if "score.xml" in names else next((n for n in names if n.endswith(".xml")), None)
            if inner is None:
                raise ValueError(f".mxl 안에 xml 없음: {path}")
            root = ET.fromstring(zf.read(inner))
    else:
        root = ET.parse(str(path)).getroot()

    score_part = None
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

    allowed: set[int] = set()
    for el in score_part:
        if _local_tag(el.tag) != "midi-instrument":
            continue
        for sub in el:
            if _local_tag(sub.tag) == "midi-unpitched" and sub.text and sub.text.strip().isdigit():
                allowed.add(int(sub.text.strip()))
    if not allowed:
        raise ValueError("midi-unpitched 없음 (드럼 파트가 아닐 수 있음)")
    return frozenset(allowed)
