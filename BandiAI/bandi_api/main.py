from __future__ import annotations

from typing import Optional

from fastapi import FastAPI, Header, HTTPException, status

from bandi_api.job_store import create_job, get_job, redis_client
from bandi_api.schemas import JobRequest

app = FastAPI(title="BandiAI Worker")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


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

