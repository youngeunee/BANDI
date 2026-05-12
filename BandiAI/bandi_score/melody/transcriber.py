from __future__ import annotations

import shutil
from pathlib import Path

import librosa
import numpy as np
import pretty_midi
from basic_pitch.inference import ICASSP_2022_MODEL_PATH, predict
import basic_pitch


def _basic_pitch_model_path() -> Path:
    """CoreML 우선 순위로 깨진 환경(Windows 등)에서는 번들 ONNX가 있으면 그걸 쓴다."""
    onnx = Path(basic_pitch.__file__).resolve().parent / "saved_models/icassp_2022/nmp.onnx"
    if onnx.is_file():
        return onnx
    return Path(ICASSP_2022_MODEL_PATH)


def extract_melody_midi_basic_pitch(
    wav_path: Path,
    midi_out: Path,
    *,
    midi_tempo: float = 120,
) -> Path:
    wav_path = Path(wav_path)
    midi_out = Path(midi_out)
    midi_out.parent.mkdir(parents=True, exist_ok=True)
    _, midi_data, _ = predict(str(wav_path), _basic_pitch_model_path(), midi_tempo=float(midi_tempo))
    midi_data.write(str(midi_out))
    return midi_out


def extract_bass_midi_basic_pitch(
    wav_path: Path,
    midi_out: Path,
    *,
    midi_tempo: float = 120,
    minimum_frequency: float = 30.0,
    maximum_frequency: float = 350.0,
) -> Path:
    wav_path = Path(wav_path)
    midi_out = Path(midi_out)
    midi_out.parent.mkdir(parents=True, exist_ok=True)
    _, midi_data, _ = predict(
        str(wav_path),
        _basic_pitch_model_path(),
        midi_tempo=float(midi_tempo),
        minimum_frequency=minimum_frequency,
        maximum_frequency=maximum_frequency,
    )
    midi_data.write(str(midi_out))
    return midi_out


def postprocess_bass_midi(path_in: Path, path_out: Path | None = None) -> Path:
    path_in = Path(path_in)
    if path_out is None:
        return path_in
    path_out = Path(path_out)
    path_out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path_in, path_out)
    return path_out


def _pyin_to_pretty_midi(
    wav_path: Path,
    *,
    midi_tempo: float,
    hop_length: int = 512,
    fmin: float | None = None,
    fmax: float | None = None,
) -> pretty_midi.PrettyMIDI:
    y, sr = librosa.load(str(wav_path), sr=None, mono=True)
    if fmin is None:
        fmin = float(librosa.note_to_hz("C3"))
    if fmax is None:
        fmax = float(librosa.note_to_hz("C7"))
    f0, _, _ = librosa.pyin(
        y,
        fmin=fmin,
        fmax=fmax,
        sr=sr,
        hop_length=hop_length,
    )
    f0 = np.asarray(f0, dtype=float)
    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop_length)
    midi = pretty_midi.PrettyMIDI(initial_tempo=float(midi_tempo))
    inst = pretty_midi.Instrument(program=0)
    frame_dur = float(hop_length / sr)
    min_note = max(frame_dur * 0.75, 0.02)

    i = 0
    n = len(f0)
    while i < n:
        if np.isnan(f0[i]):
            i += 1
            continue
        pitch = int(np.round(librosa.hz_to_midi(f0[i])))
        pitch = int(np.clip(pitch, 0, 127))
        j = i + 1
        while j < n and not np.isnan(f0[j]) and int(np.round(librosa.hz_to_midi(f0[j]))) == pitch:
            j += 1
        start = float(times[i])
        end = float(times[min(j, n - 1)] + frame_dur)
        if end - start < min_note:
            end = start + min_note
        inst.notes.append(
            pretty_midi.Note(velocity=90, pitch=pitch, start=start, end=end),
        )
        i = j

    midi.instruments.append(inst)
    return midi


def extract_melody_midi_pyin(
    wav_path: Path,
    midi_out: Path,
    *,
    midi_tempo: float = 120,
) -> Path:
    wav_path = Path(wav_path)
    midi_out = Path(midi_out)
    midi_out.parent.mkdir(parents=True, exist_ok=True)
    pm = _pyin_to_pretty_midi(wav_path, midi_tempo=float(midi_tempo))
    pm.write(str(midi_out))
    return midi_out
