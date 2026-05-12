from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import xml.etree.ElementTree as ET

from music21 import chord as m21chord
from music21 import clef, converter, instrument, meter, metadata, note, stream, tempo as m21tempo

from bandi_score.guitar.from_melody import _ensure_tab_staff_tuning, _inject_tab_fret_technicals


def _local(tag: str) -> str:
    return tag.rpartition("}")[2] or tag


_PC_BY_STEP = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def _pc(step: str, alter: int = 0) -> int:
    return (_PC_BY_STEP.get(step, 0) + int(alter)) % 12


@dataclass(frozen=True)
class HarmonySymbol:
    root_pc: int
    kind: str  # e.g. major, minor, none


def _to_symbol_map(
    estimated: dict[int, object],
) -> dict[int, HarmonySymbol]:
    out: dict[int, HarmonySymbol] = {}
    for k, v in estimated.items():
        root_pc = int(getattr(v, "root_pc"))
        kind = str(getattr(v, "kind"))
        out[int(k)] = HarmonySymbol(root_pc=root_pc, kind=kind)
    return out


def extract_harmony_by_measure(
    reference_musicxml: Path, *, part_id: str = "P2"
) -> dict[int, HarmonySymbol]:
    """레퍼런스 파트에서 마디별 <harmony>를 추출한다."""
    root = ET.parse(str(reference_musicxml)).getroot()
    part = None
    for p in root.iter():
        if _local(p.tag) == "part" and p.get("id") == part_id:
            part = p
            break
    if part is None:
        raise ValueError(f"레퍼런스 part_id={part_id!r} 를 찾지 못했습니다.")

    out: dict[int, HarmonySymbol] = {}
    for meas in part:
        if _local(meas.tag) != "measure":
            continue
        mnum_s = meas.get("number") or ""
        if not mnum_s.isdigit():
            continue
        mnum = int(mnum_s)
        harm = None
        for el in list(meas):
            if _local(el.tag) == "harmony":
                harm = el
                break
        if harm is None:
            continue
        root_step = harm.findtext("root/root-step")
        if not root_step:
            continue
        alter = int(harm.findtext("root/root-alter", default="0") or "0")
        kind = (harm.findtext("kind") or "major").strip().lower()
        if kind in {"none", "n.c", "nc"}:
            kind = "none"
        out[mnum] = HarmonySymbol(root_pc=_pc(root_step.strip().upper(), alter), kind=kind)
    return out


def extract_strum_positions(
    reference_musicxml: Path,
    *,
    part_id: str = "P2",
    grid_ql: float = 0.5,
    min_support_ratio: float = 0.25,
) -> list[float]:
    """레퍼런스에서 '스트럼이 찍히는 위치'를 학습해 마디 내 오프셋 리스트로 만든다.

    - 모든 마디의 note/rest 중 '실제 음표(note, not rest)' onset을 grid_ql로 양자화
    - 여러 마디에서 반복 등장하는 위치만 남김
    """
    score = converter.parse(str(reference_musicxml))
    part = None
    for p in score.parts:
        pid = getattr(p, "id", None)
        if pid == part_id:
            part = p
            break
    if part is None:
        # music21이 id를 안 붙이는 경우가 있어, TAB clef가 있는 두번째 파트를 우선 선택
        part = score.parts[1] if len(score.parts) > 1 else score.parts[0]

    counts: dict[float, int] = {}
    measures = list(part.getElementsByClass(stream.Measure))
    if not measures:
        return [0.0, 1.0, 2.0, 3.0]
    for m in measures:
        for n in m.notes:
            if isinstance(n, note.Rest):
                continue
            off = float(n.offset)
            q = round(off / grid_ql) * grid_ql
            counts[q] = counts.get(q, 0) + 1

    total_measures = max(1, len(measures))
    thresh = max(1, int(total_measures * float(min_support_ratio)))
    pos = sorted([p for p, c in counts.items() if c >= thresh])
    if not pos:
        pos = [0.0, 1.0, 2.0, 3.0]
    return pos


def _pick_power_chord_pitches(root_pc: int, *, max_fret: int, prefer_fret: int) -> list[int]:
    """루트 피치클래스에서 전원 코드(루트+5도+옥타브) MIDI 피치들을 고른다.

    - 6번줄(E2=40) 또는 5번줄(A2=45)에 루트를 둔다.
    - 각 줄의 프렛은 0..max_fret로 제한하고 prefer_fret 근처를 선호한다.
    """

    def best_fret(open_midi: int) -> int | None:
        best: tuple[float, int] | None = None
        for f in range(0, int(max_fret) + 1):
            if (open_midi + f) % 12 != root_pc:
                continue
            score = abs(f - int(prefer_fret)) + 0.02 * f
            if best is None or score < best[0]:
                best = (score, f)
        return None if best is None else best[1]

    f6 = best_fret(40)  # E2
    f5 = best_fret(45)  # A2
    # choose string with feasible fret closer to prefer
    choices: list[tuple[float, int, int]] = []
    if f6 is not None:
        choices.append((abs(f6 - prefer_fret), 6, f6))
    if f5 is not None:
        choices.append((abs(f5 - prefer_fret), 5, f5))
    if not choices:
        # fallback: clamp on E string
        f = max(0, min(int(max_fret), (root_pc - 40) % 12))
        choices.append((0.0, 6, f))
    _, root_string, fret = min(choices, key=lambda x: x[0])

    if root_string == 6:
        root = 40 + fret
        fifth = 45 + fret + 2
        octave = 50 + fret + 2
    else:
        root = 45 + fret
        fifth = 50 + fret + 2
        octave = 55 + fret + 2
    return [int(root), int(fifth), int(octave)]


def generate_guitar2_musicxml(
    *,
    drum_musicxml_path: Path,
    out_musicxml_path: Path,
    tempo_bpm: float,
    harmony_by_measure: dict[int, HarmonySymbol],
    strum_positions_ql: list[float],
    grid_ql: float = 0.5,
    prefer_fret: int = 7,
    max_fret: int = 24,
    title: str = "Electric Guitar 2 (Chord)",
) -> Path:
    """드럼 템플릿 마디에 맞춰 코드 스트럼 TAB 파트를 생성한다."""
    drum_score = converter.parse(str(drum_musicxml_path))
    drum_part = drum_score.parts[0]
    template_measures = list(drum_part.getElementsByClass(stream.Measure))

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

        harm = harmony_by_measure.get(int(tmpl_m.number))
        if harm is None or harm.kind == "none":
            # keep measure empty
            guitar_tab.append(m)
            continue

        chord_pitches = _pick_power_chord_pitches(
            harm.root_pc, max_fret=int(max_fret), prefer_fret=int(prefer_fret)
        )
        # simple strum: short eighth notes at learned positions
        bar_len = float(tmpl_m.barDuration.quarterLength) if tmpl_m.barDuration is not None else 4.0
        for off in strum_positions_ql:
            if off < -1e-9:
                continue
            # limit within bar
            if off > bar_len - 1e-6:
                continue
            c = m21chord.Chord([note.Note(midi=int(mp)) for mp in chord_pitches])
            c.quarterLength = float(grid_ql)
            m.insert(float(off), c)

        guitar_tab.append(m)

    out_score = stream.Score()
    out_score.insert(0, metadata.Metadata(title=title))
    out_score.insert(0, guitar_tab)
    out_musicxml_path = Path(out_musicxml_path)
    out_musicxml_path.parent.mkdir(parents=True, exist_ok=True)
    out_score.write("musicxml", fp=str(out_musicxml_path), makeNotation=True)
    # inject string/fret based on resulting pitch; should remain playable.
    _inject_tab_fret_technicals(
        out_musicxml_path,
        use_smooth_fingering=True,
        prefer_max_fret=int(max_fret),
        max_fret=int(max_fret),
    )
    _ensure_tab_staff_tuning(out_musicxml_path)
    return out_musicxml_path


def generate_guitar2_from_audio(
    *,
    wav_path: Path,
    drum_musicxml_path: Path,
    out_musicxml_path: Path,
    tempo_bpm: float,
    strum_positions_ql: list[float],
    grid_ql: float = 0.5,
    prefer_fret: int = 7,
    max_fret: int = 24,
    title: str = "Electric Guitar 2 (Chord)",
) -> Path:
    """오디오에서 마디별 코드를 추정해 기타2를 만든다."""
    from bandi_score.chords.estimator import estimate_harmony_by_measure_from_audio

    est = estimate_harmony_by_measure_from_audio(
        Path(wav_path),
        drum_musicxml_path=Path(drum_musicxml_path),
        tempo_bpm=float(tempo_bpm),
        grid_ql=float(grid_ql),
    )
    return generate_guitar2_musicxml(
        drum_musicxml_path=Path(drum_musicxml_path),
        out_musicxml_path=Path(out_musicxml_path),
        tempo_bpm=float(tempo_bpm),
        harmony_by_measure=_to_symbol_map(est),
        strum_positions_ql=strum_positions_ql,
        grid_ql=float(grid_ql),
        prefer_fret=int(prefer_fret),
        max_fret=int(max_fret),
        title=title,
    )


def generate_guitar2_from_melody_midi(
    *,
    melody_midi_path: Path,
    drum_musicxml_path: Path,
    out_musicxml_path: Path,
    tempo_bpm: float,
    strum_positions_ql: list[float],
    grid_ql: float = 0.5,
    prefer_fret: int = 7,
    max_fret: int = 24,
    title: str = "Electric Guitar 2 (Chord)",
) -> Path:
    """멜로디 MIDI(=기타1 추출 결과)로부터 마디별 코드를 만들고 기타2를 생성한다."""
    from bandi_score.chords.estimator import estimate_harmony_by_measure_from_midi

    est = estimate_harmony_by_measure_from_midi(
        Path(melody_midi_path),
        drum_musicxml_path=Path(drum_musicxml_path),
        tempo_bpm=float(tempo_bpm),
    )
    return generate_guitar2_musicxml(
        drum_musicxml_path=Path(drum_musicxml_path),
        out_musicxml_path=Path(out_musicxml_path),
        tempo_bpm=float(tempo_bpm),
        harmony_by_measure=_to_symbol_map(est),
        strum_positions_ql=strum_positions_ql,
        grid_ql=float(grid_ql),
        prefer_fret=int(prefer_fret),
        max_fret=int(max_fret),
        title=title,
    )


def generate_guitar2_from_guitar1_musicxml(
    *,
    guitar1_musicxml_path: Path,
    drum_musicxml_path: Path,
    out_musicxml_path: Path,
    tempo_bpm: float,
    strum_positions_ql: list[float],
    grid_ql: float = 0.5,
    prefer_fret: int = 7,
    max_fret: int = 24,
    title: str = "Electric Guitar 2 (Chord)",
) -> Path:
    """기타1(양자화된 MusicXML)에서 마디별 코드를 만들고 기타2를 생성한다."""
    from bandi_score.chords.estimator import estimate_harmony_by_measure_from_musicxml

    est = estimate_harmony_by_measure_from_musicxml(Path(guitar1_musicxml_path))
    return generate_guitar2_musicxml(
        drum_musicxml_path=Path(drum_musicxml_path),
        out_musicxml_path=Path(out_musicxml_path),
        tempo_bpm=float(tempo_bpm),
        harmony_by_measure=_to_symbol_map(est),
        strum_positions_ql=strum_positions_ql,
        grid_ql=float(grid_ql),
        prefer_fret=int(prefer_fret),
        max_fret=int(max_fret),
        title=title,
    )

