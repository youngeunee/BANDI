from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Header, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware

from bandi_api import config
from bandi_api.job_store import create_job, get_job, redis_client
from bandi_api.schemas import JobRequest

app = FastAPI(title="BandiAI Worker")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# 앱 시작 시 한 번만 로드
_classifier = None
_face_recognizer = None


def _get_face_recognizer():
    global _face_recognizer
    if _face_recognizer is None:
        from bandi_instrument.face_recognizer import FaceRecognizer
        _face_recognizer = FaceRecognizer()
    return _face_recognizer


def _get_classifier():
    global _classifier
    if _classifier is None:
        from bandi_instrument.classifier import InstrumentClassifier

        ckpt = config.INSTRUMENT_CHECKPOINT
        if Path(ckpt).exists():
            _classifier = InstrumentClassifier.from_checkpoint(ckpt)
        else:
            print(f"[bandi-ai] 체크포인트 없음 ({ckpt}), 제로샷 모드")
            _classifier = InstrumentClassifier()
    return _classifier


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/classify/instrument")
async def classify_instrument(
    file: UploadFile,
    face_url: Optional[str] = None,
) -> dict[str, object]:
    import io
    import urllib.request
    import numpy as np
    from PIL import Image

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="이미지 파일만 허용됩니다.")

    data = await file.read()
    try:
        image = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="이미지를 읽을 수 없습니다.")

    # 악기 분류
    classifier = _get_classifier()
    all_scores = classifier.classify_all(image)
    scores = {k: v for k, v in all_scores.items() if k != "violin"}
    best_label, best_prob = max(scores.items(), key=lambda x: x[1])
    instrument = best_label if (best_prob >= config.INSTRUMENT_THRESHOLD and best_label != "none") else "guitar"

    # 얼굴 검증
    face_verified = False
    if face_url:
        try:
            req = urllib.request.Request(face_url, headers={"User-Agent": "BandiAI/1.0"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                registered_face = Image.open(io.BytesIO(resp.read())).convert("RGB")
        except Exception:
            raise HTTPException(status_code=502, detail="얼굴 이미지를 불러올 수 없습니다.")

        recognizer = _get_face_recognizer()
        emb_registered = recognizer._get_embedding(registered_face)
        emb_live = recognizer._get_embedding(image)

        if emb_live is None:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="이미지에서 얼굴을 찾을 수 없습니다.")

        if emb_registered is not None:
            face_verified = float(np.dot(emb_live, emb_registered)) >= config.FACE_THRESHOLD

    return {"instrument": instrument, "face": face_verified}


@app.post("/face/embedding")
async def face_embedding(file: UploadFile) -> dict[str, object]:
    import io
    from PIL import Image

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Only image files are supported.")

    data = await file.read()
    try:
        image = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Failed to read image.")

    recognizer = _get_face_recognizer()
    embedding = recognizer._get_embedding(image)
    if embedding is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="No face found in image.")

    values = [float(v) for v in embedding.tolist()]
    return {"embedding": values, "dimension": len(values)}


@app.post("/jobs", status_code=status.HTTP_202_ACCEPTED)
def submit_job(
    request: JobRequest,
    authorization: Optional[str] = Header(default=None),
) -> dict[str, object]:
    # Authorization is accepted for Spring compatibility. Token validation can be
    # enabled at the gateway or deployment layer.
    client = redis_client()
    create_job(client, request)
    return {"accepted": True, "jobId": request.job_id}


@app.get("/jobs/{job_id}")
def read_job(job_id: str) -> dict[str, object]:
    client = redis_client()
    job = get_job(client, job_id)
    if job is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    analysis = job.get("analysis")
    if isinstance(analysis, dict):
        analysis = {key: value for key, value in analysis.items() if key != "beatTimes"}
    return {
        "jobId": str(job.get("jobId", job_id)),
        "url": job.get("url"),
        "status": job.get("status"),
        "stage": job.get("stage"),
        "s3Url": job.get("s3Url"),
        "errorMessage": job.get("errorMessage"),
        "analysis": analysis,
        "outputs": job.get("outputs"),
        "stemUrls": job.get("stemUrls"),
    }
