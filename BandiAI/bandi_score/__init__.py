"""Demucs 분리 스템 → 악보(MIDI / MusicXML) 유틸."""

from bandi_score.drums.transcriber import extract_drum_midi_and_xml
from bandi_score.pipeline import run_score_pipeline

try:
    from bandi_score.melody.transcriber import (
        extract_bass_midi_basic_pitch,
        extract_melody_midi_basic_pitch,
        postprocess_bass_midi,
    )

    __all__ = [
        "run_score_pipeline",
        "extract_drum_midi_and_xml",
        "extract_melody_midi_basic_pitch",
        "extract_bass_midi_basic_pitch",
        "postprocess_bass_midi",
    ]
except ModuleNotFoundError:
    # 드럼 전용 설치/배포에서는 melody 모듈이 없을 수 있음
    __all__ = [
        "run_score_pipeline",
        "extract_drum_midi_and_xml",
    ]
