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
    threshold: float = config.INSTRUMENT_THRESHOLD,
) -> dict[str, object]:
    from io import BytesIO
    from PIL import Image
    from bandi_instrument.classifier import LABEL_KO

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="이미지 파일만 허용됩니다.")

    data = await file.read()
    try:
        image = Image.open(BytesIO(data)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="이미지를 읽을 수 없습니다.")

    classifier = _get_classifier()
    all_scores = classifier.classify_all(image)
    scores = {k: v for k, v in all_scores.items() if k not in ("violin",)}
    best_label, best_prob = max(scores.items(), key=lambda x: x[1])
    if best_label == "none":
        best_label = "guitar"

    label = best_label if best_prob >= threshold else "guitar"
    return {"instrument": LABEL_KO.get(label, label)}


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

