from __future__ import annotations

import mimetypes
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


def _result_prefix(job_id: str, job: dict) -> str:
    requested_key = _normalize_prefix(job.get("key"))
    if requested_key:
        path = Path(requested_key)
        if path.suffix:
            requested_key = str(path.parent).strip(".").strip("/")
        return requested_key

    prefix = _normalize_prefix(config.S3_RESULT_PREFIX)
    return f"{prefix}/{job_id}" if prefix else str(job_id)


def upload_file_to_s3(local_path: Path, *, bucket: str, key: str) -> str:
    import boto3

    local_path = Path(local_path)
    if not local_path.is_file():
        raise FileNotFoundError(f"S3 upload file not found: {local_path}")

    content_type = mimetypes.guess_type(str(local_path))[0]
    if local_path.suffix.lower() == ".musicxml":
        content_type = "application/vnd.recordare.musicxml+xml"
    content_type = content_type or "application/octet-stream"
    boto3.client("s3").upload_file(
        str(local_path),
        bucket,
        key,
        ExtraArgs={"ContentType": content_type},
    )
    return _public_url(bucket, key)


def upload_job_musicxml_results(job_id: str, job_dir: Path, job: dict, outputs: dict[str, str]) -> dict[str, str]:
    bucket = str(job.get("bucket") or config.S3_RESULT_BUCKET).strip()
    if not bucket:
        raise ValueError("S3 result bucket is empty. Set BANDI_RESULT_BUCKET or pass bucket.")

    prefix = _result_prefix(job_id, job)
    job_dir = Path(job_dir).resolve()
    uploaded: dict[str, str] = {}
    seen: set[Path] = set()

    for name, value in sorted(outputs.items()):
        if not name.endswith("_musicxml") and not name.endswith("_pdf"):
            continue
        path = Path(value)
        if not path.is_file():
            continue
        resolved = path.resolve()
        seen.add(resolved)
        key = f"{prefix}/{path.name}"
        uploaded[name] = upload_file_to_s3(path, bucket=bucket, key=key)

    # Fallback: upload any MusicXML/PDF generated under the job folder even if it was
    # not listed in outputs for some reason.
    for path in sorted([*job_dir.rglob("*.musicxml"), *job_dir.rglob("*.pdf")]):
        resolved = path.resolve()
        if resolved in seen:
            continue
        rel_name = "_".join(path.relative_to(job_dir).parts)
        key = f"{prefix}/{rel_name}"
        uploaded[path.stem] = upload_file_to_s3(path, bucket=bucket, key=key)

    if not uploaded:
        raise FileNotFoundError(f"No MusicXML/PDF files found to upload for job={job_id}: {job_dir}")
    return uploaded


def _convert_wav_to_m4a(wav_path: Path) -> Path:
    import subprocess

    m4a_path = wav_path.with_suffix(".m4a")
    subprocess.run(
        [
            "ffmpeg", "-y", "-i", str(wav_path),
            "-c:a", "aac", "-b:a", "128k",
            str(m4a_path),
        ],
        check=True,
        capture_output=True,
    )
    return m4a_path


def upload_job_stem_results(job_id: str, job_dir: Path, job: dict) -> dict[str, str]:
    bucket = str(job.get("bucket") or config.S3_RESULT_BUCKET).strip()
    if not bucket:
        raise ValueError("S3 result bucket is empty. Set BANDI_RESULT_BUCKET or pass bucket.")

    prefix = _result_prefix(job_id, job)
    job_dir = Path(job_dir).resolve()
    uploaded: dict[str, str] = {}

    for wav_path in sorted(job_dir.glob("stems/**/*.wav")):
        if not wav_path.is_file():
            continue
        try:
            m4a_path = _convert_wav_to_m4a(wav_path)
        except Exception as exc:
            print(f"[s3_upload] m4a 변환 실패, wav 그대로 업로드: {wav_path.name} ({exc})", flush=True)
            m4a_path = wav_path
        key = f"{prefix}/stems/{m4a_path.name}"
        stem_name = wav_path.stem  # e.g. "drums", "vocals", "bass"
        uploaded[stem_name] = upload_file_to_s3(m4a_path, bucket=bucket, key=key)

    return uploaded
