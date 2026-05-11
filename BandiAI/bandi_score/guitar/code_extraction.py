from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path


def ensure_exists(path: Path, label: str) -> None:
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"{label} not found: {path}")


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
DEFAULT_BPM = 120.0

CHORD_PATTERNS = {
    "": [0, 4, 7],          # major
    "m": [0, 3, 7],         # minor
    "7": [0, 4, 7, 10],     # dominant 7
    "maj7": [0, 4, 7, 11],
    "m7": [0, 3, 7, 10],
    "sus4": [0, 5, 7],
    "dim": [0, 3, 6],
    "aug": [0, 4, 8],
}


@dataclass
class ChordEvent:
    start: float
    end: float
    root_pc: int
    quality: str
    score: float

    @property
    def name(self) -> str:
        return f"{NOTE_NAMES[self.root_pc]}{self.quality}"


def _read_bpm_from_json(path: Path) -> float | None:
    if not path.exists() or not path.is_file():
        return None

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None

    if isinstance(payload, dict):
        for key in ("bpm", "tempo"):
            val = payload.get(key)
            if isinstance(val, (int, float)) and val > 0:
                return float(val)

    return None


def find_existing_drum_bpm(work_dir: Path) -> tuple[float | None, Path | None]:
    roots = [work_dir, Path.cwd()]
    candidates: list[Path] = []

    for root in roots:
        candidates.extend(root.rglob("*drum*tempo*.json"))
        candidates.extend(root.rglob("*drum*bpm*.json"))
        candidates.extend(root.rglob("*tempo*.json"))
        candidates.extend(root.rglob("*bpm*.json"))

    candidates = [p for p in candidates if p.is_file()]
    if not candidates:
        return None, None

    for p in sorted(candidates, key=lambda x: x.stat().st_mtime, reverse=True):
        bpm = _read_bpm_from_json(p)
        if bpm is not None:
            return bpm, p

    return None, None


def find_existing_other_wav(input_audio: Path, work_dir: Path) -> Path:
    if input_audio.exists() and input_audio.is_file() and input_audio.name.lower() == "other.wav":
        return input_audio

    song_stem = input_audio.stem if input_audio.suffix else input_audio.name
    roots = [work_dir, Path.cwd()]
    candidates: list[Path] = []

    for root in roots:
        candidates.extend(root.rglob(f"{song_stem}/other.wav"))

    if not candidates:
        for root in roots:
            candidates.extend(root.rglob("other.wav"))

    candidates = [p for p in candidates if p.is_file()]
    if not candidates:
        raise FileNotFoundError(
            "No existing other.wav found. Put separated result under work-dir/cwd, "
            "for example: separated/<model>/<song_name>/other.wav"
        )

    return max(candidates, key=lambda p: p.stat().st_mtime)


def _build_chord_profile(root_pc: int, quality: str):
    import numpy as np

    profile = np.zeros(12, dtype=float)
    for interval in CHORD_PATTERNS[quality]:
        profile[(root_pc + interval) % 12] = 1.0
    return profile / (profile.sum() + 1e-8)


def _estimate_key_pc(chroma):
    import numpy as np

    major_profile = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], dtype=float)
    minor_profile = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17], dtype=float)
    c = chroma.mean(axis=1)
    c = c / (np.linalg.norm(c) + 1e-8)

    best_key = 0
    best_score = -1.0
    for root in range(12):
        maj = np.roll(major_profile, root)
        mi = np.roll(minor_profile, root)
        maj = maj / (np.linalg.norm(maj) + 1e-8)
        mi = mi / (np.linalg.norm(mi) + 1e-8)
        for prof in (maj, mi):
            s = float(np.dot(c, prof))
            if s > best_score:
                best_score = s
                best_key = root

    return best_key


def _build_candidate_chords(key_pc: int) -> list[tuple[int, str]]:
    # Diatonic-focused candidate set in major key, with common functional variants.
    degrees = [
        (0, ["", "maj7"]),
        (2, ["m", "m7"]),
        (4, ["m", "m7"]),
        (5, ["", "maj7"]),
        (7, ["", "7", "sus4"]),
        (9, ["m", "m7"]),
        (11, ["dim"]),
    ]
    out: list[tuple[int, str]] = []
    for deg, qualities in degrees:
        pc = (key_pc + deg) % 12
        for q in qualities:
            out.append((pc, q))
    return out


def _score_candidates(chroma_vec, candidates: list[tuple[int, str]]) -> list[float]:
    import numpy as np

    norm = float(np.linalg.norm(chroma_vec))
    if norm < 1e-8:
        return [0.0 for _ in candidates]
    target = chroma_vec / norm
    scores = []
    for root, quality in candidates:
        profile = _build_chord_profile(root, quality)
        scores.append(float(np.dot(target, profile)))
    return scores


def _transition_score(prev_idx: int, cur_idx: int, candidates: list[tuple[int, str]]) -> float:
    prev_root, prev_q = candidates[prev_idx]
    cur_root, cur_q = candidates[cur_idx]
    if prev_root == cur_root and prev_q == cur_q:
        return 0.10
    interval = (cur_root - prev_root) % 12
    bonus = 0.0
    if interval in {5, 7}:  # fourth/fifth motion
        bonus += 0.04
    if interval in {2, 10}:  # stepwise
        bonus += 0.02
    return bonus - 0.03


def _viterbi_decode(bar_scores: list[list[float]], candidates: list[tuple[int, str]]) -> list[int]:
    import math

    if not bar_scores:
        return []
    n_states = len(candidates)
    n_steps = len(bar_scores)
    dp = [[-math.inf] * n_states for _ in range(n_steps)]
    bp = [[0] * n_states for _ in range(n_steps)]
    for s in range(n_states):
        dp[0][s] = bar_scores[0][s]
    for t in range(1, n_steps):
        for s in range(n_states):
            best_prev = 0
            best_val = -math.inf
            for p in range(n_states):
                val = dp[t - 1][p] + _transition_score(p, s, candidates)
                if val > best_val:
                    best_val = val
                    best_prev = p
            dp[t][s] = best_val + bar_scores[t][s]
            bp[t][s] = best_prev
    last = max(range(n_states), key=lambda s: dp[-1][s])
    path = [last]
    for t in range(n_steps - 1, 0, -1):
        path.append(bp[t][path[-1]])
    path.reverse()
    return path


def estimate_bpm_from_audio(y, sr: int, hop_length: int = 512) -> float:
    import librosa
    import numpy as np

    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    tempo, _ = librosa.beat.beat_track(
        onset_envelope=onset_env,
        sr=sr,
        hop_length=hop_length,
    )
    bpm = float(np.asarray(tempo).reshape(-1)[0]) if np.size(tempo) else 0.0
    if bpm <= 1e-6:
        return DEFAULT_BPM
    return bpm


def get_bar_boundaries(total_duration: float, bpm: float, beats_per_bar: int = 4):
    bar_dur = (60.0 / max(1e-6, bpm)) * float(beats_per_bar)
    out = [0.0]
    t = 0.0
    while t + bar_dur < total_duration:
        t += bar_dur
        out.append(t)
    out.append(total_duration)
    return out


def extract_chords_from_other_wav(
    input_wav: Path,
    output_mid: Path,
    output_txt: Path,
    bpm: float = DEFAULT_BPM,
    sample_rate: int = 22050,
    hop_length: int = 512,
    beats_per_chord: int = 4,
    min_score: float = 0.35,
) -> tuple[Path, Path]:
    try:
        import librosa
        import numpy as np
        import pretty_midi
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(
            f"Missing dependency: {missing}. Install with: pip install librosa pretty_midi numpy"
        ) from exc

    ensure_exists(input_wav, "other wav")
    ensure_dir(output_mid.parent)
    ensure_dir(output_txt.parent)

    y, sr = librosa.load(str(input_wav), sr=sample_rate, mono=True)
    y_harm, _ = librosa.effects.hpss(y)

    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sr, hop_length=hop_length)
    beat_boundaries = get_bar_boundaries(total_duration=len(y_harm) / float(sr), bpm=bpm, beats_per_bar=beats_per_chord)
    total_dur = len(y_harm) / float(sr)
    key_pc = _estimate_key_pc(chroma)
    candidates = _build_candidate_chords(key_pc)

    midi = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    inst = pretty_midi.Instrument(program=26, name="chord_role_guitar1")

    events: list[ChordEvent] = []
    bar_scores: list[list[float]] = []
    bar_times: list[tuple[float, float]] = []
    for i in range(len(beat_boundaries) - 1):
        start_t = float(beat_boundaries[i])
        end_t = float(beat_boundaries[i + 1])
        start_f = int(librosa.time_to_frames(start_t, sr=sr, hop_length=hop_length))
        end_f = int(librosa.time_to_frames(end_t, sr=sr, hop_length=hop_length))
        end_f = max(end_f, start_f + 1)

        seg = chroma[:, start_f:end_f]
        if seg.size == 0:
            continue

        chroma_vec = seg.mean(axis=1)
        scores = _score_candidates(chroma_vec, candidates)
        bar_scores.append(scores)
        bar_times.append((start_t, end_t))

    path = _viterbi_decode(bar_scores=bar_scores, candidates=candidates)
    for i, state in enumerate(path):
        start_t, end_t = bar_times[i]
        root_pc, quality = candidates[state]
        score = bar_scores[i][state]
        if score < min_score:
            continue
        events.append(ChordEvent(start=start_t, end=end_t, root_pc=root_pc, quality=quality, score=score))

    merged: list[ChordEvent] = []
    for ev in events:
        if merged and merged[-1].root_pc == ev.root_pc and merged[-1].quality == ev.quality:
            merged[-1].end = ev.end
            merged[-1].score = (merged[-1].score + ev.score) / 2.0
        else:
            merged.append(ev)

    for ev in merged:
        root_midi = 40 + ev.root_pc  # E2(40) ~ B2(47) anchor region
        intervals = CHORD_PATTERNS.get(ev.quality, CHORD_PATTERNS[""])
        velocity = 88
        for iv in intervals:
            p = root_midi + iv
            if 40 <= p <= 88:
                inst.notes.append(
                    pretty_midi.Note(
                        velocity=velocity,
                        pitch=int(p),
                        start=float(ev.start),
                        end=float(max(ev.start + 0.08, ev.end)),
                    )
                )

    midi.instruments.append(inst)
    midi.write(str(output_mid))

    with output_txt.open("w", encoding="utf-8") as f:
        for ev in merged:
            f.write(f"{ev.start:.3f}\t{ev.end:.3f}\t{ev.name}\t{ev.score:.3f}\n")

    print(f"[INFO] detected chord segments: {len(merged)}")
    print(f"[OK] chord midi: {output_mid}")
    print(f"[OK] chord labels: {output_txt}")
    return output_mid, output_txt


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Extract guitar chord progression MIDI from existing other.wav.",
    )
    parser.add_argument(
        "input_audio",
        type=Path,
        help="Song filename (e.g. happy.mp3) or direct other.wav path",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=Path("./guitar_stage_output"),
        help="Working directory where existing separated files are searched",
    )
    parser.add_argument(
        "--bpm",
        type=float,
        default=None,
        help="Tempo in BPM. If omitted, try drum BPM JSON, else auto-estimate from audio.",
    )
    parser.add_argument(
        "--drum-bpm-json",
        type=Path,
        default=None,
        help="Optional path to drum tempo json (expects bpm/tempo key).",
    )
    parser.add_argument(
        "--beats-per-chord",
        type=int,
        default=4,
        help="Beats per chord segment. Default 4 means one chord per bar in 4/4.",
    )
    parser.add_argument(
        "--min-score",
        type=float,
        default=0.35,
        help="Minimum chord confidence (0.0~1.0)",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        ensure_dir(args.work_dir)

        other_wav = find_existing_other_wav(args.input_audio, args.work_dir)
        song_name = args.input_audio.stem if args.input_audio.suffix else args.input_audio.name
        out_dir = Path("result") / song_name / "midi"
        chord_mid = out_dir / "guitar_code.mid"
        chord_txt = out_dir / "guitar_code.txt"

        print(f"[INFO] reuse other wav: {other_wav}")
        bpm_source = "default"
        resolved_bpm: float | None = None

        if args.bpm is not None and args.bpm > 0:
            resolved_bpm = float(args.bpm)
            bpm_source = "cli"
        else:
            if args.drum_bpm_json:
                drum_bpm = _read_bpm_from_json(args.drum_bpm_json)
                if drum_bpm is not None:
                    resolved_bpm = drum_bpm
                    bpm_source = f"drum_json:{args.drum_bpm_json}"
            else:
                drum_bpm, drum_json_path = find_existing_drum_bpm(args.work_dir)
                if drum_bpm is not None:
                    resolved_bpm = drum_bpm
                    bpm_source = f"drum_json:{drum_json_path}"

        if resolved_bpm is None:
            try:
                import librosa
            except ModuleNotFoundError as exc:
                missing = getattr(exc, "name", "dependency")
                raise RuntimeError(
                    f"Missing dependency: {missing}. Install with: pip install librosa"
                ) from exc

            y, sr = librosa.load(str(other_wav), sr=22050, mono=True)
            resolved_bpm = estimate_bpm_from_audio(y=y, sr=sr, hop_length=512)
            bpm_source = "auto_beat_track"

        print(f"[INFO] BPM: {resolved_bpm:.2f} ({bpm_source})")
        print(f"[INFO] beats per chord: {args.beats_per_chord}")

        extract_chords_from_other_wav(
            input_wav=other_wav,
            output_mid=chord_mid,
            output_txt=chord_txt,
            bpm=resolved_bpm,
            beats_per_chord=args.beats_per_chord,
            min_score=args.min_score,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
