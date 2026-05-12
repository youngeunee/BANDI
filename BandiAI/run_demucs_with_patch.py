"""
torchaudio 2.9+ 가 WAV 저장에 TorchCodec/FFmpeg DLL을 요구해 Windows에서 실패할 때,
demucs가 스템을 .wav로 쓰기 전에 soundfile 기반 저장으로 바꿉니다.

사용: python run_demucs_with_patch.py -n htdemucs -o ... --device cpu track.mp3
"""

from __future__ import annotations

import runpy
import sys
from pathlib import Path


def apply_soundfile_save_patch() -> None:
    import soundfile as sf
    from demucs.audio import encode_mp3, prevent_clip
    import demucs.audio as audio

    def save_audio(
        wav,
        path,
        samplerate: int,
        bitrate: int = 320,
        clip: str = "rescale",
        bits_per_sample: int | float = 16,
        as_float: bool = False,
        preset: int = 2,
    ):
        wav = prevent_clip(wav, mode=clip)
        path = Path(path)
        suffix = path.suffix.lower()
        if suffix == ".mp3":
            encode_mp3(wav, path, samplerate, bitrate, preset, verbose=True)
            return
        if suffix == ".wav":
            x = wav.detach().cpu().float().numpy()
            if x.ndim == 2:
                x = x.transpose(1, 0)
            if as_float or bits_per_sample == 32:
                subtype = "FLOAT"
            elif bits_per_sample == 24:
                subtype = "PCM_24"
            else:
                subtype = "PCM_16"
            sf.write(str(path), x, samplerate, subtype=subtype)
            return
        if suffix == ".flac":
            x = wav.detach().cpu().float().numpy()
            if x.ndim == 2:
                x = x.transpose(1, 0)
            sf.write(str(path), x, samplerate, format="FLAC")
            return
        raise ValueError(f"Invalid suffix for path: {suffix}")

    audio.save_audio = save_audio


if __name__ == "__main__":
    apply_soundfile_save_patch()
    runpy.run_module("demucs.separate", run_name="__main__")
