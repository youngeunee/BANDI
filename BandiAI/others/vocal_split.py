from __future__ import annotations

import argparse
from pathlib import Path

from demucs_stage import ensure_dir, ensure_exists

VOCAL_FILENAMES = ("vocals.wav", "vocal.wav", "vocal.wave", "vocals.wave")


def hz_to_midi_pitch(f0: float) -> int:
    import numpy as np

    return int(round(69 + 12 * np.log2(f0 / 440.0)))


def midi_to_hz(midi_pitch: int) -> float:
    return 440.0 * (2.0 ** ((midi_pitch - 69) / 12.0))


def detect_bpm(audio: "np.ndarray", sr: int) -> float:
    import librosa
    import numpy as np

    tempo, _ = librosa.beat.beat_track(y=audio, sr=sr)
    bpm = float(np.atleast_1d(tempo)[0])
    if bpm <= 0:
        bpm = 120.0
    while bpm < 60:
        bpm *= 2
    while bpm > 240:
        bpm /= 2
    return bpm


def extract_lyrics(vocals_wav: Path) -> list[tuple[str, float]]:
    try:
        import whisper
        if not hasattr(whisper, "load_model"):
            raise ImportError("not openai-whisper")
    except Exception:
        print("[WARN] openai-whisper not available; skip lyrics")
        return []

    try:
        print("[INFO] transcribing lyrics with Whisper ...")
        model = whisper.load_model("base")
        result = model.transcribe(
            str(vocals_wav),
            language="ko",
            word_timestamps=True,
            fp16=False,
        )

        words: list[tuple[str, float]] = []
        for seg in (result.get("segments") or []) if result else []:
            for w in (seg.get("words") or []):
                text = (w.get("word") or "").strip()
                start = float(w.get("start") or 0.0)
                if text:
                    words.append((text, start))

        print(f"[INFO] lyrics words: {len(words)}")
        return words
    except Exception as exc:
        print(f"[WARN] lyrics extraction failed: {exc}")
        return []


def run_bve(
    vocals_wav: Path,
    work_dir: Path,
    model_name: str = "UVR-BVE-4B_SN-44100-2.pth",
) -> Path:
    try:
        from audio_separator.separator import Separator
    except ModuleNotFoundError:
        raise RuntimeError(
            "audio-separator not installed. Run: pip install 'audio-separator[cpu]'"
        )

    song_name = vocals_wav.parent.name
    bve_dir = work_dir / "bve" / song_name
    ensure_dir(bve_dir)

    stem = vocals_wav.stem
    cached = list(bve_dir.glob(f"{stem}*(Instrumental)*.wav"))
    if cached:
        lead = max(cached, key=lambda p: p.stat().st_mtime)
        print(f"[INFO] reuse BVE lead vocal: {lead}")
        return lead

    print(f"[INFO] running BVE ({model_name}) on {vocals_wav.name} ...")
    import logging

    sep = Separator(
        output_dir=str(bve_dir),
        model_file_dir=str(work_dir / "models"),
        output_format="WAV",
        log_level=logging.WARNING,
    )
    sep.load_model(model_name)
    output_files = sep.separate(str(vocals_wav))

    def _resolve(path_str: str) -> Path:
        p = Path(path_str)
        return p if p.exists() else bve_dir / p.name

    resolved = [_resolve(p) for p in output_files]
    lead_files = [p for p in resolved if "(Instrumental)" in p.name and p.exists()]
    if not lead_files:
        existing = [p for p in resolved if p.exists()]
        if not existing:
            raise RuntimeError(f"BVE produced no output files. Got: {output_files}")
        lead_files = existing

    lead = max(lead_files, key=lambda p: p.stat().st_size)
    print(f"[INFO] BVE lead vocal: {lead}")
    return lead


def _extract_spectrogram_candidates(
    S_mag: "np.ndarray",
    freqs: "np.ndarray",
    top_k: int = 5,
    min_hz: float = 80.0,
    max_hz: float = 1200.0,
) -> list[list[tuple[int, float]]]:
    import numpy as np

    bins = np.where((freqs >= min_hz) & (freqs <= max_hz))[0]
    if len(bins) == 0:
        return [[] for _ in range(S_mag.shape[1])]

    candidates: list[list[tuple[int, float]]] = []
    for t in range(S_mag.shape[1]):
        col = S_mag[bins, t]
        if col.size == 0:
            candidates.append([])
            continue

        k = min(top_k, col.size)
        idx_rel = np.argpartition(col, -k)[-k:]
        idx_rel = idx_rel[np.argsort(col[idx_rel])[::-1]]

        frame_cands: list[tuple[int, float]] = []
        for r in idx_rel:
            amp = float(col[r])
            if amp <= 0:
                continue
            hz = float(freqs[bins[r]])
            midi = hz_to_midi_pitch(hz)
            frame_cands.append((midi, amp))

        candidates.append(frame_cands)

    return candidates


def _merge_frame_candidate(
    base: list[list[tuple[int, float]]],
    frame_idx: int,
    pitch: int,
    score: float,
) -> None:
    if frame_idx < 0 or frame_idx >= len(base):
        return
    base[frame_idx].append((pitch, score))


def _inject_crepe_candidates(
    audio: "np.ndarray",
    sr: int,
    hop_length: int,
    frame_candidates: list[list[tuple[int, float]]],
) -> None:
    import numpy as np

    try:
        import torch
        import torchcrepe
    except Exception:
        print("[WARN] torchcrepe unavailable; skip CREPE candidates")
        return

    audio_tensor = torch.tensor(audio, dtype=torch.float32).unsqueeze(0)
    device = "cuda" if torch.cuda.is_available() else "cpu"

    with torch.no_grad():
        f0, periodicity = torchcrepe.predict(
            audio_tensor,
            sr,
            hop_length=hop_length,
            fmin=80.0,
            fmax=1200.0,
            model="tiny",
            decoder=torchcrepe.decode.viterbi,
            return_periodicity=True,
            batch_size=2048,
            device=device,
        )

    f0 = f0.squeeze(0).cpu().numpy()
    periodicity = periodicity.squeeze(0).cpu().numpy()

    n = min(len(f0), len(frame_candidates))
    for i in range(n):
        hz = float(f0[i])
        conf = float(periodicity[i])
        if hz <= 0 or np.isnan(hz) or conf < 0.35:
            continue
        pitch = hz_to_midi_pitch(hz)
        _merge_frame_candidate(frame_candidates, i, pitch, conf * 10.0)


def _inject_basicpitch_candidates(
    wav_path: Path,
    sr: int,
    hop_length: int,
    frame_candidates: list[list[tuple[int, float]]],
) -> None:
    try:
        from basic_pitch.inference import predict
    except Exception:
        print("[WARN] basic-pitch unavailable; skip BasicPitch candidates")
        return

    try:
        _, _, note_events = predict(str(wav_path))
    except Exception as exc:
        print(f"[WARN] basic-pitch inference failed: {exc}")
        return

    if note_events is None:
        return

    for ev in note_events:
        if len(ev) < 3:
            continue
        onset, offset, pitch = float(ev[0]), float(ev[1]), int(round(ev[2]))
        confidence = float(ev[3]) if len(ev) > 3 else 0.5
        s = int(onset * sr / hop_length)
        e = int(offset * sr / hop_length)
        if e <= s:
            e = s + 1
        for i in range(s, min(e, len(frame_candidates))):
            _merge_frame_candidate(frame_candidates, i, pitch, confidence * 8.0)


def _compress_candidates(
    frame_candidates: list[list[tuple[int, float]]],
    min_pitch: int,
    max_pitch: int,
    max_per_frame: int = 8,
) -> list[list[tuple[int, float]]]:
    compressed: list[list[tuple[int, float]]] = []

    for cands in frame_candidates:
        acc: dict[int, float] = {}
        for p, s in cands:
            if p < min_pitch or p > max_pitch:
                continue
            if p in acc:
                acc[p] = max(acc[p], float(s))
            else:
                acc[p] = float(s)

        ranked = sorted(acc.items(), key=lambda x: x[1], reverse=True)[:max_per_frame]
        compressed.append([(int(p), float(s)) for p, s in ranked])

    return compressed


def _select_melody_path(
    frame_candidates: list[list[tuple[int, float]]],
    continuity_weight: float = 0.22,
    range_weight: float = 0.07,
    rest_penalty: float = 0.20,
    expected_low: int = 52,
    expected_high: int = 88,
) -> list[int | None]:
    import math

    states: list[list[int | None]] = []
    scores: list[dict[int | None, float]] = []
    back: list[dict[int | None, int | None]] = []

    for i, cands in enumerate(frame_candidates):
        frame_states: list[int | None] = [None]
        for p, _ in cands:
            if p not in frame_states:
                frame_states.append(p)

        states.append(frame_states)
        sc: dict[int | None, float] = {}
        bc: dict[int | None, int | None] = {}

        for cur in frame_states:
            if i == 0:
                sc[cur] = 0.0
                bc[cur] = None
                continue

            best_prev = None
            best_score = -1e18

            for prev in states[i - 1]:
                prev_score = scores[i - 1].get(prev, -1e18)
                if prev_score <= -1e17:
                    continue

                add = 0.0
                if cur is None:
                    add -= rest_penalty
                else:
                    energy = 0.0
                    for p, s in frame_candidates[i]:
                        if p == cur:
                            energy = max(energy, s)
                    add += math.log1p(max(0.0, energy))

                    if prev is not None:
                        d = abs(cur - prev)
                        add -= continuity_weight * d

                    if cur < expected_low:
                        add -= range_weight * (expected_low - cur)
                    elif cur > expected_high:
                        add -= range_weight * (cur - expected_high)

                total = prev_score + add
                if total > best_score:
                    best_score = total
                    best_prev = prev

            sc[cur] = best_score
            bc[cur] = best_prev

        scores.append(sc)
        back.append(bc)

    if not states:
        return []

    last_state = max(scores[-1], key=lambda k: scores[-1][k])
    path: list[int | None] = [last_state]
    for i in range(len(states) - 1, 0, -1):
        prev = back[i][path[-1]]
        path.append(prev)
    path.reverse()
    return path


def _median_smooth_optional(path: list[int | None], window: int = 7) -> list[int | None]:
    import numpy as np

    if window < 3 or window % 2 == 0:
        return path

    half = window // 2
    out: list[int | None] = []

    for i in range(len(path)):
        lo = max(0, i - half)
        hi = min(len(path), i + half + 1)
        seg = [v for v in path[lo:hi] if v is not None]
        if not seg:
            out.append(None)
            continue
        out.append(int(round(float(np.median(seg)))))

    return out


def _path_to_notes(
    path: list[int | None],
    hop_length: int,
    sr: int,
    min_note_duration: float,
) -> list[tuple[int, float, float]]:
    notes: list[tuple[int, float, float]] = []
    cur: int | None = None
    start_idx: int | None = None

    for i, p in enumerate(path):
        if p is None:
            if cur is not None and start_idx is not None:
                s = start_idx * hop_length / sr
                e = i * hop_length / sr
                if e - s >= min_note_duration:
                    notes.append((cur, s, e))
                cur = None
                start_idx = None
            continue

        if cur is None:
            cur = p
            start_idx = i
        elif p != cur:
            s = (start_idx or 0) * hop_length / sr
            e = i * hop_length / sr
            if e - s >= min_note_duration:
                notes.append((cur, s, e))
            cur = p
            start_idx = i

    if cur is not None and start_idx is not None:
        s = start_idx * hop_length / sr
        e = len(path) * hop_length / sr
        if e - s >= min_note_duration:
            notes.append((cur, s, e))

    return notes


def extract_vocal_midi(
    input_wav: Path,
    output_mid: Path,
    bpm: float | None = None,
    sample_rate: int = 22050,
    n_fft: int = 2048,
    hop_length: int = 256,
    min_note_duration: float = 0.09,
    min_pitch: int = 48,
    max_pitch: int = 96,
    detector: str = "hybrid",
) -> Path:
    try:
        import librosa
        import numpy as np
        import pretty_midi
    except ModuleNotFoundError as exc:
        missing = getattr(exc, "name", "dependency")
        raise RuntimeError(
            f"Missing dependency: {missing}. Install with: pip install librosa pretty_midi numpy"
        ) from exc

    ensure_exists(input_wav, "input vocal wav")
    ensure_dir(output_mid.parent)

    audio, _ = librosa.load(str(input_wav), sr=sample_rate, mono=True)
    if audio.size == 0:
        raise ValueError(f"Empty audio file: {input_wav}")

    if bpm is None:
        bpm = detect_bpm(audio, sample_rate)
        print(f"[INFO] auto-detected BPM: {bpm:.1f}")
    else:
        print(f"[INFO] using fixed BPM: {bpm:.1f}")

    S = librosa.stft(audio, n_fft=n_fft, hop_length=hop_length)
    S_mag = np.abs(S)
    freqs = librosa.fft_frequencies(sr=sample_rate, n_fft=n_fft)

    frame_candidates = _extract_spectrogram_candidates(
        S_mag=S_mag,
        freqs=freqs,
        top_k=6,
        min_hz=80.0,
        max_hz=1400.0,
    )

    if detector in {"crepe", "hybrid"}:
        _inject_crepe_candidates(audio, sample_rate, hop_length, frame_candidates)
    if detector in {"basicpitch", "hybrid"}:
        _inject_basicpitch_candidates(input_wav, sample_rate, hop_length, frame_candidates)

    frame_candidates = _compress_candidates(
        frame_candidates,
        min_pitch=min_pitch,
        max_pitch=max_pitch,
        max_per_frame=8,
    )

    melody_path = _select_melody_path(
        frame_candidates,
        continuity_weight=0.22,
        range_weight=0.07,
        rest_penalty=0.20,
        expected_low=max(min_pitch, 52),
        expected_high=min(max_pitch, 88),
    )

    melody_path = _median_smooth_optional(melody_path, window=7)
    notes = _path_to_notes(melody_path, hop_length, sample_rate, min_note_duration)

    pm = pretty_midi.PrettyMIDI(initial_tempo=float(bpm))
    inst = pretty_midi.Instrument(program=0, name="Vocal Melody")

    for pitch, start, end in notes:
        if end <= start:
            continue
        inst.notes.append(pretty_midi.Note(velocity=90, pitch=int(pitch), start=float(start), end=float(end)))

    pm.instruments.append(inst)

    lyrics = extract_lyrics(input_wav)
    if lyrics and inst.notes:
        note_starts = [n.start for n in inst.notes]
        for word, t in lyrics:
            nearest = min(note_starts, key=lambda s: abs(s - t))
            pm.lyrics.append(pretty_midi.Lyric(word, nearest))
        pm.lyrics.sort(key=lambda l: l.time)
        print(f"[INFO] lyrics attached: {len(pm.lyrics)}")

    pm.write(str(output_mid))
    print(f"[INFO] vocal notes: {len(inst.notes)}")
    return output_mid


def _collect_vocal_candidates(root: Path) -> list[Path]:
    candidates: list[Path] = []
    for name in VOCAL_FILENAMES:
        candidates.extend(root.rglob(name))
    return [p for p in candidates if p.is_file()]


def find_existing_vocals_wav(input_audio: Path, work_dir: Path) -> Path:
    normalized_name = input_audio.name.lower()

    if input_audio.exists() and input_audio.is_file() and normalized_name in VOCAL_FILENAMES:
        return input_audio

    if input_audio.exists() and input_audio.is_dir():
        inside = _collect_vocal_candidates(input_audio)
        if inside:
            return max(inside, key=lambda p: p.stat().st_mtime)

    song_stem = input_audio.stem if input_audio.suffix else input_audio.name
    roots = [work_dir, Path.cwd()]
    candidates: list[Path] = []

    safe_song_stem = song_stem not in {"", ".", ".."} and "/" not in song_stem and "\\" not in song_stem
    if safe_song_stem:
        for root in roots:
            for name in VOCAL_FILENAMES:
                candidates.extend(root.rglob(f"{song_stem}/{name}"))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        for root in roots:
            candidates.extend(_collect_vocal_candidates(root))

    candidates = [p for p in candidates if p.is_file()]

    if not candidates:
        raise FileNotFoundError(
            "No vocal wav found. Expected one of vocals.wav/vocal.wav/vocal.wave under input folder, work-dir, or cwd."
        )

    return max(candidates, key=lambda p: p.stat().st_mtime)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Generalized vocal melody extraction with multi-candidate selection.")
    parser.add_argument("input_audio", type=Path, help="Song filename, folder path, or direct vocal wav path")
    parser.add_argument("--work-dir", type=Path, default=Path("./vocal_stage_output"))
    parser.add_argument("--bpm", type=float, default=None, help="If omitted, BPM is auto-detected")
    parser.add_argument("--bve", action="store_true", help="Run BVE before extraction")
    parser.add_argument("--bve-model", type=str, default="UVR-BVE-4B_SN-44100-2.pth", help="BVE model name")
    parser.add_argument("--detector", type=str, default="hybrid", choices=["hybrid", "crepe", "basicpitch", "spec"], help="Candidate injector")

    args, extras = parser.parse_known_args(argv)
    for token in extras:
        if "=" not in token:
            raise ValueError(f"Unknown argument: {token}")
        key, value = token.split("=", 1)
        key = key.strip().lower()
        value = value.strip()

        if key in {"work_dir", "workdir"}:
            args.work_dir = Path(value)
        elif key == "bpm":
            args.bpm = float(value)
        elif key == "bve":
            args.bve = value.lower() in {"1", "true", "yes", "on"}
        elif key in {"bve_model", "bve-model"}:
            args.bve_model = value
        elif key == "detector":
            args.detector = value
        else:
            raise ValueError(f"Unsupported key=value option: {key}")

    return args


def main(argv: list[str] | None = None) -> int:
    try:
        args = parse_args(argv)
        ensure_dir(args.work_dir)

        vocals_wav = find_existing_vocals_wav(input_audio=args.input_audio, work_dir=args.work_dir)
        print(f"[INFO] reuse vocal wav: {vocals_wav}")

        input_wav = vocals_wav
        if args.bve:
            input_wav = run_bve(vocals_wav=vocals_wav, work_dir=args.work_dir, model_name=args.bve_model)

        song_name = vocals_wav.parent.name
        out_mid = args.work_dir / "midi" / "vocal" / song_name / "vocal_melody.mid"

        det = args.detector
        if det == "spec":
            det = "none"

        extract_vocal_midi(
            input_wav=input_wav,
            output_mid=out_mid,
            bpm=args.bpm,
            detector=det,
        )
    except Exception as exc:
        print(f"[ERROR] {exc}")
        return 1

    print(f"[OK] complete: {out_mid}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
