from __future__ import annotations

import os
from pathlib import Path


def _env(name: str, default: str) -> str:
    value = os.getenv(name)
    return default if value is None or value.strip() == "" else value.strip()


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None or value.strip() == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


REDIS_URL = _env("REDIS_URL", "redis://localhost:6379/0")
REDIS_QUEUE_KEY = _env("REDIS_QUEUE_KEY", "bandi:ai:jobs")
REDIS_JOB_KEY_PREFIX = _env("REDIS_JOB_KEY_PREFIX", "bandi:ai:job:")
JOB_TTL_SECONDS = int(_env("JOB_TTL_SECONDS", "86400"))

WORK_DIR = Path(_env("BANDI_AI_WORK_DIR", "./bandi_ai_output")).resolve()
DEMUX_MODEL = _env("BANDI_DEMUCS_MODEL", "htdemucs_6s")
DEMUCS_DEVICE = _env("BANDI_DEMUCS_DEVICE", "cpu")
ARRANGEMENT_DEVICE = _env("BANDI_ARRANGEMENT_DEVICE", "cpu")
ARRANGEMENT_PIANO_MODEL = _env("BANDI_ARRANGEMENT_PIANO_MODEL", "LongshenOu/m2m_pianist_dur")
DEFAULT_BEATS = int(_env("BANDI_DEFAULT_BEATS", "4"))
DEFAULT_BEAT_TYPE = int(_env("BANDI_DEFAULT_BEAT_TYPE", "4"))
BEAT_DIVISION = int(_env("BANDI_BEAT_DIVISION", "4"))
VOCAL_MELODY_USE_BVE = _env_bool("BANDI_VOCAL_MELODY_USE_BVE", False)
VOCAL_MELODY_BVE_MODEL = _env("BANDI_VOCAL_MELODY_BVE_MODEL", "UVR-BVE-4B_SN-44100-2.pth")
VOCAL_MELODY_BVE_DEVICE = _env("BANDI_VOCAL_MELODY_BVE_DEVICE", "cpu")

S3_RESULT_BUCKET = _env("BANDI_RESULT_BUCKET", "bandi-s3-bucket")
S3_RESULT_PREFIX = _env("BANDI_RESULT_PREFIX", "bandi")
S3_PUBLIC_BASE_URL = _env("BANDI_S3_PUBLIC_BASE_URL", "")

MUSESCORE_BIN = _env("BANDI_MUSESCORE_BIN", "mscore3")
MUSESCORE_TIMEOUT = int(_env("BANDI_MUSESCORE_TIMEOUT", "120"))

INSTRUMENT_CHECKPOINT = _env("BANDI_INSTRUMENT_CHECKPOINT", "./bandi_instrument.pt")
INSTRUMENT_THRESHOLD = float(_env("BANDI_INSTRUMENT_THRESHOLD", "0.4"))
FACE_THRESHOLD = float(_env("BANDI_FACE_THRESHOLD", "0.4"))

