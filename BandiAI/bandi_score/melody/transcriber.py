from __future__ import annotations

from pathlib import Path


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
