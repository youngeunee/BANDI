from __future__ import annotations

import mimetypes
import shutil
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from bandi_api import config


def _normalize_prefix(value: Optional[str]) -> str:
    if value is None:
        return ""
    return str(value).strip().strip("/")


def _public_url(bucket: str, key: str) -> str:
    base = config.S3_PUBLIC_BASE_URL.strip().rstrip("/")
    quoted_key = quote(key, safe="/")
    if base:
        return f"{base}/{quoted_key}"
    return f"https://{bucket}.s3.amazonaws.com/{quoted_key}"


def make_result_zip(job_dir: Path, output_zip: Optional[Path] = None) -> Path:
    job_dir = Path(job_dir).resolve()
    if not job_dir.is_dir():
        raise FileNotFoundError(f"job_dir not found: {job_dir}")
    output_zip = Path(output_zip) if output_zip is not None else job_dir / "result.zip"
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    if output_zip.exists():
        output_zip.unlink()
    archive_base = output_zip.with_suffix("")
    archive_path = shutil.make_archive(str(archive_base), "zip", root_dir=str(job_dir))
    return Path(archive_path)


def upload_file_to_s3(local_path: Path, *, bucket: str, key: str) -> str:
    import boto3

    local_path = Path(local_path)
    if not local_path.is_file():
        raise FileNotFoundError(f"S3 upload file not found: {local_path}")

    content_type = mimetypes.guess_type(str(local_path))[0] or "application/octet-stream"
    boto3.client("s3").upload_file(
        str(local_path),
        bucket,
        key,
        ExtraArgs={"ContentType": content_type},
    )
    return _public_url(bucket, key)


def upload_job_result(job_id: str, job_dir: Path, job: dict) -> str:
    bucket = str(job.get("bucket") or config.S3_RESULT_BUCKET).strip()
    if not bucket:
        raise ValueError("S3 result bucket is empty. Set BANDI_RESULT_BUCKET or pass bucket.")

    requested_key = _normalize_prefix(job.get("key"))
    if requested_key:
        key = requested_key
        if key.endswith("/"):
            key = f"{key}result.zip"
        elif not key.lower().endswith(".zip"):
            key = f"{key}/result.zip"
    else:
        prefix = _normalize_prefix(config.S3_RESULT_PREFIX)
        key = f"{prefix}/{job_id}/result.zip" if prefix else f"{job_id}/result.zip"

    result_zip = make_result_zip(Path(job_dir))
    return upload_file_to_s3(result_zip, bucket=bucket, key=key)
