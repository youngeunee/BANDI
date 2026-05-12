from __future__ import annotations

import json
import time
from typing import Any

import redis

from bandi_api import config
from bandi_api.schemas import JobRequest


def redis_client() -> redis.Redis:
    return redis.Redis.from_url(config.REDIS_URL, decode_responses=True)


def _job_key(job_id: str) -> str:
    return f"{config.REDIS_JOB_KEY_PREFIX}{job_id}"


def _now() -> float:
    return time.time()


def save_job(client: redis.Redis, payload: dict[str, Any]) -> dict[str, Any]:
    payload["updatedAt"] = _now()
    client.set(_job_key(str(payload["jobId"])), json.dumps(payload), ex=config.JOB_TTL_SECONDS)
    return payload


def create_job(client: redis.Redis, request: JobRequest) -> dict[str, Any]:
    source = str(request.source_url or request.url) if (request.source_url or request.url) else None
    payload: dict[str, Any] = {
        "jobId": request.job_id,
        "url": source,
        "bucket": request.bucket,
        "key": request.key,
        "status": "PENDING",
        "stage": "QUEUED",
        "s3Url": None,
        "errorMessage": None,
        "analysis": None,
        "outputs": None,
        "updatedAt": _now(),
    }
    save_job(client, payload)
    client.rpush(config.REDIS_QUEUE_KEY, request.job_id)
    return payload


def get_job(client: redis.Redis, job_id: str) -> dict[str, Any] | None:
    raw = client.get(_job_key(job_id))
    if raw is None:
        return None
    data = json.loads(raw)
    data.setdefault("jobId", job_id)
    return data


def update_job(
    client: redis.Redis,
    job_id: str,
    *,
    status: str | None = None,
    stage: str | None = None,
    s3_url: str | None = None,
    error_message: str | None = None,
    analysis: dict[str, Any] | None = None,
    outputs: dict[str, str] | None = None,
) -> dict[str, Any]:
    payload = get_job(client, job_id)
    if payload is None:
        payload = {
            "jobId": job_id,
            "url": None,
            "bucket": None,
            "key": None,
            "status": "PENDING",
            "stage": None,
            "s3Url": None,
            "errorMessage": None,
            "analysis": None,
            "outputs": None,
        }
    if status is not None:
        payload["status"] = status
    if stage is not None:
        payload["stage"] = stage
    if s3_url is not None:
        payload["s3Url"] = s3_url
    if error_message is not None:
        payload["errorMessage"] = error_message
    if analysis is not None:
        payload["analysis"] = analysis
    if outputs is not None:
        payload["outputs"] = outputs
    return save_job(client, payload)

