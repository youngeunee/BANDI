from __future__ import annotations

import argparse
from pathlib import Path
from statistics import median
from typing import Any, Dict, List, Tuple

try:
    import pretty_midi
except ModuleNotFoundError as exc:
    raise RuntimeError("Missing dependency: pretty_midi. Install with: pip install pretty_midi") from exc

if __package__:
    from .chordmini_melody.service import SheetSageRuntime
    from .vocal_stage import _extract_lyrics, _run_bve
else:
    import sys

    THIS_DIR = Path(__file__).resolve().parent
    if str(THIS_DIR) not in sys.path:
        sys.path.insert(0, str(THIS_DIR))
    from chordmini_melody.service import SheetSageRuntime  # type: ignore
    from vocal_stage import _extract_lyrics, _run_bve  # type: ignore


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def _attach_lyrics(pm: pretty_midi.PrettyMIDI, words: List[Tuple[str, float]]) -> None:
    if not words:
        return
    note_starts: List[float] = []
    for inst in pm.instruments:
        if inst.is_drum:
            continue
        note_starts.extend([float(n.start) for n in inst.notes])
    note_starts.sort()

    for word, t in words:
        if note_starts:
            lyric_time = min(note_starts, key=lambda s: abs(s - t))
        else:
            lyric_time = float(t)
        pm.lyrics.append(pretty_midi.Lyric(word, lyric_time))
    pm.lyrics.sort(key=lambda l: float(l.time))


def _correct_octave_continuity(
    note_events: List[Dict[str, Any]],
    *,
    min_pitch: int = 40,
    max_pitch: int = 96,
    max_reasonable_jump: int = 12,
    low_median_threshold: int = 48,
    high_median_threshold: int = 84,
) -> List[Dict[str, Any]]:
    """Reduce octave errors while preserving the melodic pitch class."""
    indexed = list(enumerate(note_events))
    ordered = sorted(indexed, key=lambda item: (float(item[1].get("onset", 0.0)), int(item[1].get("pitch", 60)), item[0]))
    if len(ordered) < 2:
        return [dict(event) for event in note_events]

    corrected_ordered: List[Tuple[int, Dict[str, Any]]] = []
    for idx, (original_index, event) in enumerate(ordered):
        cur = dict(event)
        pitch = int(cur.get("pitch", 60))

        candidates = []
        for shift in (-24, -12, 0, 12, 24):
            cand = pitch + shift
            if min_pitch <= cand <= max_pitch:
                candidates.append(cand)
        if not candidates:
            candidates = [max(0, min(127, pitch))]

        prev_pitch = int(corrected_ordered[-1][1]["pitch"]) if corrected_ordered else None
        next_pitch = None
        for _, nxt in ordered[idx + 1:]:
            nxt_pitch = int(nxt.get("pitch", 60))
            if min_pitch <= nxt_pitch <= max_pitch:
                next_pitch = nxt_pitch
                break

        def score(candidate: int) -> Tuple[float, int]:
            cost = 0.0
            if prev_pitch is not None:
                jump = abs(candidate - prev_pitch)
                cost += jump
                if jump > max_reasonable_jump:
                    cost += (jump - max_reasonable_jump) * 2.5
            if next_pitch is not None:
                # Lookahead is weaker so real upcoming leaps are not over-flattened.
                cost += abs(candidate - next_pitch) * 0.35
            return cost, abs(candidate - pitch)

        cur["pitch"] = min(candidates, key=score)
        corrected_ordered.append((original_index, cur))

    restored = [dict(event) for event in note_events]
    for original_index, event in corrected_ordered:
        restored[original_index] = event
    return _correct_global_octave_range(
        restored,
        min_pitch=min_pitch,
        max_pitch=max_pitch,
        low_median_threshold=low_median_threshold,
        high_median_threshold=high_median_threshold,
    )


def _correct_global_octave_range(
    note_events: List[Dict[str, Any]],
    *,
    min_pitch: int,
    max_pitch: int,
    low_median_threshold: int,
    high_median_threshold: int,
) -> List[Dict[str, Any]]:
    pitches = [int(event.get("pitch", 60)) for event in note_events]
    if not pitches:
        return [dict(event) for event in note_events]

    med = float(median(pitches))
    shift = 0
    if med < low_median_threshold:
        shift = 12
    elif med > high_median_threshold:
        shift = -12

    if shift == 0:
        return [dict(event) for event in note_events]

    shifted: List[Dict[str, Any]] = []
    for event in note_events:
        cur = dict(event)
        pitch = int(cur.get("pitch", 60))
        candidate = pitch + shift
        if min_pitch <= candidate <= max_pitch:
            cur["pitch"] = candidate
        shifted.append(cur)
    return shifted


def _correct_segment_octave(
    note_events: List[Dict[str, Any]],
    *,
    segment_duration: float = 4.0,
    octave_tolerance: int = 4,
    min_pitch: int = 40,
    max_pitch: int = 96,
) -> List[Dict[str, Any]]:
    """인접 구간 median과 비교해 통으로 한 옥타브 틀린 구간을 보정한다."""
    if len(note_events) < 4:
        return [dict(e) for e in note_events]

    result = [dict(e) for e in note_events]
    onsets = [float(e.get("onset", 0.0)) for e in result]
    max_onset = max(onsets)

    # 구간별로 인덱스와 median 미리 계산
    segments: List[Tuple[List[int], float]] = []
    seg_start = 0.0
    while seg_start <= max_onset:
        seg_end = seg_start + segment_duration
        indices = [i for i, o in enumerate(onsets) if seg_start <= o < seg_end]
        if indices:
            seg_med = float(median([int(result[i]["pitch"]) for i in indices]))
            segments.append((indices, seg_med))
        seg_start = seg_end

    if len(segments) < 2:
        return result

    for s_idx, (indices, seg_med) in enumerate(segments):
        # 앞뒤 이웃 세그먼트 median 수집
        neighbor_meds = []
        if s_idx > 0:
            neighbor_meds.append(segments[s_idx - 1][1])
        if s_idx < len(segments) - 1:
            neighbor_meds.append(segments[s_idx + 1][1])

        if not neighbor_meds:
            continue

        neighbor_med = float(median(neighbor_meds))
        diff = seg_med - neighbor_med

        # 앞뒤 이웃 대비 ~12 semitone 어긋나면 한 옥타브 에러로 판단
        if abs(abs(diff) - 12) <= octave_tolerance:
            shift = -12 if diff > 0 else 12
            for i in indices:
                new_pitch = int(result[i]["pitch"]) + shift
                if min_pitch <= new_pitch <= max_pitch:
                    result[i]["pitch"] = new_pitch

    return result


def _correct_octave_with_pyin(
    note_events: List[Dict[str, Any]],
    audio_path: Path,
    *,
    hop_length: int = 512,
    voiced_prob_threshold: float = 0.5,
    min_pitch: int = 40,
    max_pitch: int = 96,
) -> List[Dict[str, Any]]:
    """pYIN으로 측정한 실제 f0를 이용해 SheetSage의 옥타브 오류를 보정한다."""
    import librosa
    import numpy as np

    y, sr = librosa.load(str(audio_path), sr=None, mono=True)
    f0, _, voiced_probs = librosa.pyin(
        y,
        fmin=float(librosa.note_to_hz("C2")),
        fmax=float(librosa.note_to_hz("C7")),
        sr=sr,
        hop_length=hop_length,
    )
    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop_length)

    result = [dict(e) for e in note_events]
    for event in result:
        onset = float(event.get("onset", 0.0))
        offset = float(event.get("offset", onset + 0.1))
        sheetsage_pitch = int(event["pitch"])

        mask = (times >= onset) & (times < offset) & (voiced_probs >= voiced_prob_threshold)
        if not np.any(mask):
            continue

        f0_segment = f0[mask]
        f0_segment = f0_segment[~np.isnan(f0_segment)]
        if len(f0_segment) == 0:
            continue

        pyin_pitch = int(round(float(librosa.hz_to_midi(float(np.median(f0_segment))))))
        pyin_pitch = int(np.clip(pyin_pitch, 0, 127))

        sheetsage_class = sheetsage_pitch % 12
        pyin_class = pyin_pitch % 12

        if sheetsage_class == pyin_class:
            # pitch class 일치 → pYIN의 옥타브 그대로 사용
            if min_pitch <= pyin_pitch <= max_pitch:
                event["pitch"] = pyin_pitch
        else:
            # pitch class 불일치 → SheetSage의 pitch class 유지하되 가장 가까운 옥타브로
            candidates = [sheetsage_class + 12 * o for o in range(11) if min_pitch <= sheetsage_class + 12 * o <= max_pitch]
            if candidates:
                event["pitch"] = min(candidates, key=lambda p: abs(p - pyin_pitch))

    return result


def _notes_to_midi(note_events: List[Dict[str, Any]], output_mid: Path, tempo_bpm: float = 120.0) -> Path:
    ensure_dir(output_mid.parent)
    pm = pretty_midi.PrettyMIDI(initial_tempo=float(tempo_bpm))
    inst = pretty_midi.Instrument(program=0, name="Vocal Melody")
    for event in note_events:
        onset = float(event.get("onset", 0.0))
        offset = float(event.get("offset", onset + 0.1))
        pitch = int(event.get("pitch", 60))
        velocity = int(event.get("velocity", 90))
        if offset <= onset:
            offset = onset + 0.1
        inst.notes.append(
            pretty_midi.Note(
                velocity=max(1, min(127, velocity)),
                pitch=max(0, min(127, pitch)),
                start=onset,
                end=offset,
            )
        )
    pm.instruments.append(inst)
    pm.write(str(output_mid))
    return output_mid


def _cap_note_durations_by_bars(
    note_events: List[Dict[str, Any]],
    *,
    bpm: float,
    beats_per_bar: int = 4,
    max_bars: float = 2.0,
) -> List[Dict[str, Any]]:
    if bpm <= 0 or beats_per_bar <= 0 or max_bars <= 0:
        return [dict(event) for event in note_events]

    max_duration = (60.0 / float(bpm)) * float(beats_per_bar) * float(max_bars)
    capped: List[Dict[str, Any]] = []
    for event in note_events:
        cur = dict(event)
        onset = float(cur.get("onset", 0.0))
        offset = float(cur.get("offset", onset + 0.1))
        if offset - onset > max_duration:
            cur["offset"] = onset + max_duration
        capped.append(cur)
    return capped


def process_melody(
    input_audio: Path,
    work_dir: Path,
    with_lyrics: bool = True,
    bpm: float | None = None,
    correct_octave: bool = False,
    use_bve: bool = False,
    bve_model: str = "UVR-BVE-4B_SN-44100-2.pth",
    bve_device: str = "cpu",
) -> Path:
    if bpm is not None and bpm <= 0:
        raise ValueError("bpm must be a positive number")
    input_audio = input_audio.resolve()
    song_name = input_audio.stem if input_audio.suffix else input_audio.name
    out_mid = work_dir / song_name / "midi" / "melody.mid"
    transcription_audio = input_audio

    if use_bve:
        transcription_audio = _run_bve(
            vocals_wav=input_audio,
            work_dir=work_dir,
            song_name=song_name,
            model_name=bve_model,
            device=bve_device,
        ).resolve()

    runtime = SheetSageRuntime()
    try:
        result = runtime.transcribe_file(
            str(transcription_audio),
            source_name=transcription_audio.name,
            tempo_bpm=float(bpm) if bpm is not None else None,
        )
        note_events: List[Dict[str, Any]] = result.get("noteEvents", [])
        tempo_bpm = float(bpm) if bpm is not None else float(result.get("tempoBpm", 120))
        beats_per_bar = int(result.get("beatsPerMeasure", 4) or 4)
        if correct_octave:
            note_events = _correct_octave_continuity(note_events)
            note_events = _correct_segment_octave(note_events)
            note_events = _correct_octave_with_pyin(note_events, transcription_audio)
        note_events = _cap_note_durations_by_bars(
            note_events,
            bpm=tempo_bpm,
            beats_per_bar=beats_per_bar,
            max_bars=2.0,
        )
        _notes_to_midi(note_events, out_mid, tempo_bpm=tempo_bpm)

        if with_lyrics:
            words = _extract_lyrics(input_audio)
            if words:
                pm = pretty_midi.PrettyMIDI(str(out_mid))
                _attach_lyrics(pm, words)
                pm.write(str(out_mid))
                print(f"[INFO] lyrics attached: {len(pm.lyrics)}")
        return out_mid
    except Exception as exc:
        raise RuntimeError(f"SheetSage failed: {exc}") from exc


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="ChordMini melody extraction with lyrics attached to melody.mid",
    )
    parser.add_argument("input_audio", type=Path, help="Input song audio path")
    parser.add_argument("--work-dir", type=Path, default=Path("./result"))
    parser.add_argument("--no-lyrics", action="store_true", help="Do not attach lyrics to MIDI")
    parser.add_argument("--bpm", type=float, default=None, help="Tempo BPM to use instead of SheetSage's detected tempo")
    parser.add_argument("--correct-octave", action="store_true", help="Apply octave-continuity correction to melody notes")
    parser.add_argument("--bve", action="store_true", help="Run Backing Vocal Extractor before SheetSage")
    parser.add_argument("--bve-model", type=str, default="UVR-BVE-4B_SN-44100-2.pth", help="BVE model filename")
    parser.add_argument("--bve-device", type=str, default="cpu", help="BVE device")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        ensure_dir(args.work_dir)
        if not args.input_audio.exists():
            raise FileNotFoundError(f"Input audio not found: {args.input_audio}")

        out_mid = process_melody(
            input_audio=args.input_audio,
            work_dir=args.work_dir,
            with_lyrics=not args.no_lyrics,
            bpm=args.bpm,
            correct_octave=args.correct_octave,
            use_bve=args.bve,
            bve_model=args.bve_model,
            bve_device=args.bve_device,
        )
    except Exception as exc:
        import traceback

        traceback.print_exc()
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] complete: {out_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
