from __future__ import annotations

from pathlib import Path


def preprocess_bass_main_melody_wav(
    audio_wav: Path,
    out_wav: Path,
    *,
    sr: int = 22050,
    fmin_hz: float = 38.0,
    fmax_hz: float = 280.0,
    hpss_margin: tuple[float, float] = (1.0, 10.0),
    peak_half_width_bins: int = 4,
    mask_floor: float = 0.06,
    n_fft: int = 4096,
    hop_length: int = 512,
) -> Path:
    """librosa: HPSS로 타격·잡음을 줄이고, 저역대에서 프레임별 최강 성분(메인 선율) 위주만 남긴다.

    Basic Pitch 전에 쓰면 베이스에 안 어울리는 상위·타격 성분이 줄어든다.
    """
    import numpy as np
    import soundfile as sf

    import librosa

    audio_wav = audio_wav.resolve()
    out_wav = out_wav.resolve()
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    y, _sr = librosa.load(str(audio_wav), sr=sr, mono=True)
    y_h, _y_p = librosa.effects.hpss(y, margin=hpss_margin)

    S = librosa.stft(y_h, n_fft=n_fft, hop_length=hop_length, window="hann")
    S_mag, S_phase = librosa.magphase(S)
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)
    band = np.where((freqs >= fmin_hz) & (freqs <= fmax_hz))[0]
    if band.size == 0:
        y_out = y_h
    else:
        mask = np.full_like(S_mag, mask_floor)
        n_frames = S_mag.shape[1]
        prev_peak = band[len(band) // 2]
        for t in range(n_frames):
            col = S_mag[band, t]
            vmax = float(np.max(col)) if col.size else 0.0
            if vmax < 1e-8:
                peak = prev_peak
            else:
                peak = int(band[int(np.argmax(col))])
            prev_peak = peak
            lo = max(0, peak - peak_half_width_bins)
            hi = min(S_mag.shape[0], peak + peak_half_width_bins + 1)
            mask[lo:hi, t] = 1.0
        S_out_mag = S_mag * mask
        S_out = S_out_mag * np.exp(1.0j * S_phase)
        y_out = librosa.istft(S_out, hop_length=hop_length, n_fft=n_fft, length=len(y_h))

    y_out = librosa.util.normalize(y_out, axis=0)
    sf.write(str(out_wav), y_out, sr, subtype="PCM_16")
    return out_wav


def extract_melody_midi_basic_pitch(audio_wav: Path, out_midi: Path) -> Path:
    try:
        from basic_pitch import FilenameSuffix, build_icassp_2022_model_path, ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import predict
    except ImportError as exc:
        raise RuntimeError(
            "멜로디 전사에 basic_pitch가 필요합니다. `pip install basic-pitch` 후 다시 실행하세요."
        ) from exc

    out_midi.parent.mkdir(parents=True, exist_ok=True)
    if out_midi.exists():
        out_midi.unlink()

    onnx_p = build_icassp_2022_model_path(FilenameSuffix.onnx)
    model_path = str(onnx_p) if onnx_p.is_file() else str(ICASSP_2022_MODEL_PATH)
    _model_output, midi_data, _note_events = predict(
        audio_path=str(audio_wav),
        model_or_model_path=model_path,
    )
    midi_data.write(str(out_midi))
    if not out_midi.exists():
        raise RuntimeError(f"Basic Pitch MIDI 저장 실패: {out_midi}")
    return out_midi


def extract_bass_midi_basic_pitch(
    audio_wav: Path,
    out_midi: Path,
    *,
    preprocessed_wav: Path | None = None,
) -> Path:
    """베이스 스템 → librosa 메인선 전처리 WAV → Basic Pitch MIDI."""
    audio_wav = audio_wav.resolve()
    out_midi = out_midi.resolve()
    if preprocessed_wav is None:
        preprocessed_wav = out_midi.parent / f"{out_midi.stem}_librosa_main.wav"
    preprocess_bass_main_melody_wav(audio_wav, preprocessed_wav)
    return extract_melody_midi_basic_pitch(preprocessed_wav, out_midi)


def _first_bpm_from_midi(midi_path: Path) -> float:
    import mido

    mid = mido.MidiFile(str(midi_path))
    for tr in mid.tracks:
        for msg in tr:
            if msg.is_meta and msg.type == "set_tempo" and int(msg.tempo) > 0:
                return 60_000_000.0 / float(msg.tempo)
    return 120.0


def _inject_tempo(midi_path: Path, bpm: float) -> None:
    import mido

    tempo = int(round(60_000_000.0 / max(float(bpm), 1e-6)))
    mid = mido.MidiFile(str(midi_path))
    found = False
    for tr in mid.tracks:
        for i, msg in enumerate(tr):
            if msg.is_meta and msg.type == "set_tempo":
                tr[i] = mido.MetaMessage("set_tempo", tempo=tempo, time=msg.time)
                found = True
    if (not found) and mid.tracks:
        mid.tracks[0].insert(0, mido.MetaMessage("set_tempo", tempo=tempo, time=0))
    mid.save(str(midi_path))


def postprocess_bass_midi(
    in_midi: Path,
    out_midi: Path,
    *,
    max_pitch: int = 55,
    beat_division: int = 2,
) -> Path:
    """베이스 MIDI 후보정.

    - 고음(노이즈) 제거: pitch > max_pitch 제거
    - 3연음/16분 쉼표 회피: 8분(기본) 격자로 시작/길이 양자화
    - 베이스 단음화: 동시발음에서는 가장 높은 1음만 유지, 중첩 음표 제거
    """
    from pretty_midi import Instrument, Note, PrettyMIDI

    in_midi = in_midi.resolve()
    out_midi = out_midi.resolve()
    out_midi.parent.mkdir(parents=True, exist_ok=True)

    bpm = _first_bpm_from_midi(in_midi)
    step = (60.0 / max(bpm, 1e-6)) / max(int(beat_division), 1)
    min_dur = step

    pm = PrettyMIDI(str(in_midi))
    raw: list[tuple[float, float, int, int]] = []
    for inst in pm.instruments:
        if inst.is_drum:
            continue
        for n in inst.notes:
            p = int(n.pitch)
            if p > int(max_pitch):
                continue
            s = round(float(n.start) / step) * step
            e = round(float(n.end) / step) * step
            if e <= s:
                e = s + min_dur
            raw.append((s, e, p, int(n.velocity)))
    raw.sort(key=lambda x: (x[0], -x[2], x[1]))

    mono: list[tuple[float, float, int, int]] = []
    i = 0
    eps = 1e-7
    while i < len(raw):
        s = raw[i][0]
        same = [raw[i]]
        j = i + 1
        while j < len(raw) and abs(raw[j][0] - s) <= eps:
            same.append(raw[j])
            j += 1
        keep = max(same, key=lambda x: x[2])
        mono.append(keep)
        i = j

    no_overlap: list[tuple[float, float, int, int]] = []
    prev_end = 0.0
    for s, e, p, v in mono:
        s2 = max(s, prev_end)
        s2 = round(s2 / step) * step
        e2 = max(e, s2 + min_dur)
        e2 = round(e2 / step) * step
        if e2 <= s2:
            e2 = s2 + min_dur
        no_overlap.append((s2, e2, p, v))
        prev_end = e2

    inst = Instrument(program=33, is_drum=False, name="Electric Bass")
    inst.notes = [
        Note(velocity=v, pitch=p, start=s, end=e) for s, e, p, v in no_overlap
    ]
    inst.pitch_bends = []
    inst.control_changes = []

    out_pm = PrettyMIDI()
    out_pm.instruments = [inst]
    out_pm.write(str(out_midi))
    _inject_tempo(out_midi, bpm)
    return out_midi
