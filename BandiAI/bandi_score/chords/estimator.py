from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np

import xml.etree.ElementTree as ET
import pretty_midi


@dataclass(frozen=True)
class EstimatedHarmony:
    root_pc: int
    kind: str  # "major" | "minor" | "none"


_PC_BY_STEP = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def _chroma_templates() -> dict[tuple[int, str], np.ndarray]:
    """12-dim chord templates for maj/min triads."""
    templ: dict[tuple[int, str], np.ndarray] = {}
    for r in range(12):
        maj = np.zeros(12, dtype=np.float32)
        maj[r] = 1.0
        maj[(r + 4) % 12] = 0.85
        maj[(r + 7) % 12] = 0.9
        templ[(r, "major")] = maj

        mi = np.zeros(12, dtype=np.float32)
        mi[r] = 1.0
        mi[(r + 3) % 12] = 0.85
        mi[(r + 7) % 12] = 0.9
        templ[(r, "minor")] = mi
    return templ


_TEMPLATES = _chroma_templates()


def _best_chord_from_chroma(chroma12: np.ndarray, *, none_threshold: float = 0.22) -> EstimatedHarmony:
    """Pick best maj/min chord; return none if too flat."""
    x = np.asarray(chroma12, dtype=np.float32)
    s = float(x.sum())
    if not np.isfinite(s) or s <= 1e-6:
        return EstimatedHarmony(root_pc=0, kind="none")
    x = x / s

    # if spectrum is too uniform, call it none
    peaked = float(x.max() - np.median(x))
    if peaked < none_threshold:
        return EstimatedHarmony(root_pc=0, kind="none")

    best: tuple[float, int, str] | None = None
    for (r, kind), t in _TEMPLATES.items():
        sc = float(np.dot(x, t))
        if best is None or sc > best[0]:
            best = (sc, r, kind)
    assert best is not None
    return EstimatedHarmony(root_pc=int(best[1]), kind=str(best[2]))


def estimate_harmony_by_measure_from_audio(
    wav_path: Path,
    *,
    drum_musicxml_path: Path,
    tempo_bpm: float,
    hop_length: int = 512,
    grid_ql: float = 0.5,
) -> dict[int, EstimatedHarmony]:
    """오디오에서 마디별 코드를 추정해 (마디번호 -> Harmony) 로 반환한다.

    매우 단순한 triad 기반 추정기다.
    - 장점: 의존성(주로 librosa)만 있으면 즉시 동작
    - 단점: 재즈/전조/복잡한 보이싱에 약함(튜닝 필요)
    """
    wav_path = Path(wav_path)
    drum_musicxml_path = Path(drum_musicxml_path)

    try:
        import librosa  # type: ignore
    except Exception as exc:  # pragma: no cover
        raise RuntimeError("librosa가 필요합니다. (pip install librosa)") from exc

    # measure lengths from drum template (music21)
    from music21 import converter, stream  # imported lazily

    drum_score = converter.parse(str(drum_musicxml_path))
    drum_part = drum_score.parts[0]
    measures = list(drum_part.getElementsByClass(stream.Measure))
    if not measures:
        return {}

    bar_lens = [float(m.barDuration.quarterLength) for m in measures]
    starts = []
    acc = 0.0
    for bl in bar_lens:
        starts.append(acc)
        acc += bl

    # audio -> chroma frames
    y, sr = librosa.load(str(wav_path), sr=None, mono=True)
    chroma = librosa.feature.chroma_cqt(y=y, sr=sr, hop_length=int(hop_length))
    times = librosa.frames_to_time(np.arange(chroma.shape[1]), sr=sr, hop_length=int(hop_length))

    quarter_sec = 60.0 / float(tempo_bpm)
    q_times = times / quarter_sec  # seconds -> quarterLength timeline

    out: dict[int, EstimatedHarmony] = {}
    for idx, m in enumerate(measures):
        mnum = int(getattr(m, "number", idx + 1))
        a = starts[idx]
        b = a + bar_lens[idx]
        mask = (q_times >= a - 1e-6) & (q_times < b - 1e-6)
        if not np.any(mask):
            out[mnum] = EstimatedHarmony(root_pc=0, kind="none")
            continue
        avg = np.mean(chroma[:, mask], axis=1)

        # enforce simple grid: optional smoothing by downsampling within bar
        if grid_ql > 1e-9:
            # pick representative frames near each grid point and average
            pts = np.arange(a, b, float(grid_ql))
            local = []
            for p in pts:
                near = np.abs(q_times - p) < float(grid_ql) * 0.45
                if np.any(near):
                    local.append(np.mean(chroma[:, near], axis=1))
            if local:
                avg = np.mean(np.stack(local, axis=0), axis=0)

        out[mnum] = _best_chord_from_chroma(avg)
    return out


def estimate_harmony_by_measure_from_midi(
    midi_path: Path,
    *,
    drum_musicxml_path: Path,
    tempo_bpm: float,
    min_note_sec: float = 0.04,
    none_threshold: float = 0.05,
) -> dict[int, EstimatedHarmony]:
    """기타1(멜로디) MIDI로부터 마디별 코드를 추정한다.

    - 드럼 MusicXML에서 마디 길이를 얻는다.
    - MIDI 노트를 (초 -> quarterLength)로 변환해 마디로 버킷팅한다.
    - 마디 내 피치클래스 히스토그램(지속시간 가중치)로 maj/min triad를 고른다.
    """
    midi_path = Path(midi_path)
    drum_musicxml_path = Path(drum_musicxml_path)

    from music21 import converter, stream  # lazy

    drum_score = converter.parse(str(drum_musicxml_path))
    drum_part = drum_score.parts[0]
    measures = list(drum_part.getElementsByClass(stream.Measure))
    if not measures:
        return {}

    bar_lens = [float(m.barDuration.quarterLength) for m in measures]
    starts = []
    acc = 0.0
    for bl in bar_lens:
        starts.append(acc)
        acc += bl
    total_ql = acc

    quarter_sec = 60.0 / float(tempo_bpm)

    def ql(t_sec: float) -> float:
        return float(t_sec) / quarter_sec

    pm = pretty_midi.PrettyMIDI(str(midi_path))
    notes = []
    for inst in pm.instruments:
        if inst.is_drum:
            continue
        for n in inst.notes:
            dur = float(n.end - n.start)
            if dur < float(min_note_sec):
                continue
            notes.append((float(n.start), float(n.end), int(n.pitch)))

    # accumulate per-measure chroma12 (duration-weighted)
    chroma_by_m: dict[int, np.ndarray] = {int(measures[i].number): np.zeros(12, dtype=np.float32) for i in range(len(measures))}

    for t0, t1, p in notes:
        a = max(0.0, ql(t0))
        b = max(a + 1e-6, ql(t1))
        if a >= total_ql:
            continue
        b = min(b, total_ql)
        pc = int(p) % 12
        # distribute overlap into measures
        for i in range(len(measures)):
            ms = starts[i]
            me = ms + bar_lens[i]
            ov = max(0.0, min(b, me) - max(a, ms))
            if ov > 1e-6:
                mnum = int(measures[i].number)
                chroma_by_m[mnum][pc] += float(ov)

    out: dict[int, EstimatedHarmony] = {}
    for i in range(len(measures)):
        mnum = int(measures[i].number)
        out[mnum] = _best_chord_from_chroma(chroma_by_m[mnum], none_threshold=float(none_threshold))
    return out


def estimate_harmony_by_measure_from_musicxml(
    musicxml_path: Path,
    *,
    none_threshold: float = 0.10,
) -> dict[int, EstimatedHarmony]:
    """정렬(양자화)된 MusicXML로부터 마디별 코드를 추정한다.

    기타1 MusicXML은 이미 드럼 템플릿 마디에 맞춰져 있으므로,
    raw MIDI 시간축 문제를 피할 수 있다.
    """
    musicxml_path = Path(musicxml_path)
    root = ET.parse(str(musicxml_path)).getroot()

    def local(tag: str) -> str:
        return tag.rpartition("}")[2] or tag

    part = None
    for ch in list(root):
        if local(ch.tag) == "part":
            part = ch
            break
    if part is None:
        return {}

    chroma_by_m: dict[int, np.ndarray] = {}
    for meas in part:
        if local(meas.tag) != "measure":
            continue
        mnum_s = meas.get("number") or ""
        if not mnum_s.isdigit():
            continue
        mnum = int(mnum_s)
        acc = chroma_by_m.setdefault(mnum, np.zeros(12, dtype=np.float32))
        for el in list(meas):
            if local(el.tag) != "note":
                continue
            if el.find("rest") is not None:
                continue
            pe = el.find("pitch")
            if pe is None:
                continue
            step = pe.findtext("step")
            octv = pe.findtext("octave")
            if not step or not octv:
                continue
            alter = int(pe.findtext("alter", default="0") or "0")
            base = _PC_BY_STEP.get(step.strip().upper(), 0)
            pc = (base + alter) % 12
            dur = el.findtext("duration")
            w = float(int(dur)) if dur and dur.strip().isdigit() else 1.0
            acc[int(pc)] += max(1.0, w)

    out: dict[int, EstimatedHarmony] = {}
    for mnum, chroma in chroma_by_m.items():
        out[int(mnum)] = _best_chord_from_chroma(chroma, none_threshold=float(none_threshold))
    return out

