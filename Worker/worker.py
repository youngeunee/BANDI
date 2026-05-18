import json
import glob
import os
import shutil
import subprocess
import time
import uuid
from typing import Annotated

import boto3
from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, HttpUrl


load_dotenv()

WORKER_API_TOKEN = os.getenv("WORKER_API_TOKEN")

TMP_DIR = os.getenv("TMP_DIR", "/tmp/bandi-worker")
S3_BUCKET = os.getenv("S3_BUCKET")
S3_REGION = os.getenv("AWS_DEFAULT_REGION") or os.getenv("S3_REGION")
S3_OUTPUT_KEY_PREFIX = os.getenv("S3_OUTPUT_KEY_PREFIX", "bandi/uploads/audio").strip("/")
YTDLP_BIN = os.getenv("YTDLP_BIN", "yt-dlp")
YTDLP_COOKIES_FILE = os.getenv("YTDLP_COOKIES_FILE", "/work/cookies-runtime.txt")
YTDLP_FORMAT = os.getenv("YTDLP_FORMAT", "bestaudio/best")
YTDLP_EXTRACTOR_ARGS = os.getenv(
    "YTDLP_EXTRACTOR_ARGS",
    "",
)

MAX_DURATION = 600
MAX_FILESIZE = 50 * 1024 * 1024
MIN_INTERVAL = 3

YTDLP_BASE_COMMAND = [
    YTDLP_BIN,
    "--no-update",
    "--js-runtimes",
    "node",
    "--remote-components",
    "ejs:github",
    "--no-playlist",
]

if YTDLP_COOKIES_FILE and os.path.exists(YTDLP_COOKIES_FILE):
    YTDLP_BASE_COMMAND.extend(["--cookies", YTDLP_COOKIES_FILE])

if YTDLP_EXTRACTOR_ARGS:
    YTDLP_BASE_COMMAND.extend(["--extractor-args", YTDLP_EXTRACTOR_ARGS])

last_request_time = 0
jobs = {}

os.makedirs(TMP_DIR, exist_ok=True)

s3_client = boto3.client("s3")
app = FastAPI(title="Bandi Worker")


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exception: RequestValidationError):
    body = await request.body()
    print(f"[VALIDATION_ERROR] path={request.url.path} errors={exception.errors()} body={body.decode('utf-8', errors='replace')}")
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": exception.errors()},
    )


class JobRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    job_id: str = Field(alias="jobId")
    url: HttpUrl


def save_job(job_id, status, url=None, s3_url=None, thumbnail_url=None, error=None, title=None):
    current = jobs.get(job_id, {})
    jobs[job_id] = {
        "jobId": job_id,
        "url": url or current.get("url"),
        "title": title if title is not None else current.get("title"),
        "status": status,
        "s3Url": s3_url,
        "thumbnailUrl": thumbnail_url,
        "errorMessage": error,
        "updatedAt": time.time(),
    }


def rate_limited():
    global last_request_time

    now = time.time()
    wait = MIN_INTERVAL - (now - last_request_time)
    if wait > 0:
        time.sleep(wait)

    last_request_time = time.time()


def run_ytdlp(args, *, capture_output=False):
    rate_limited()

    result = subprocess.run(
        [*YTDLP_BASE_COMMAND, *args],
        capture_output=capture_output,
        text=True,
    )

    if result.returncode != 0:
        stderr = (result.stderr or "").strip()
        stdout = (result.stdout or "").strip()
        detail = stderr or stdout or f"exit code {result.returncode}"
        raise RuntimeError(f"yt-dlp failed: {detail}")

    return result


def update_job(job_id, status, s3_url=None, thumbnail_url=None, error=None, title=None):
    save_job(job_id, status, s3_url=s3_url, thumbnail_url=thumbnail_url, error=error, title=title)
    print(f"[STATUS] job_id={job_id} status={status} s3_url={s3_url} thumbnail_url={thumbnail_url} error={error}")


def create_pdf_thumbnail(pdf_path, thumbnail_path):
    try:
        import fitz
    except ImportError as exception:
        raise RuntimeError("PyMuPDF is required to create PDF thumbnails.") from exception

    document = fitz.open(pdf_path)
    try:
        if document.page_count == 0:
            raise RuntimeError("PDF has no pages.")

        page = document.load_page(0)
        pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
        pixmap.save(thumbnail_path)
        return thumbnail_path
    finally:
        document.close()


def get_video_info(url):
    result = run_ytdlp(["--dump-json", "-f", YTDLP_FORMAT, url], capture_output=True)
    return json.loads(result.stdout)


def validate_video(info):
    duration = info.get("duration")
    filesize = info.get("filesize") or info.get("filesize_approx")

    if duration and duration > MAX_DURATION:
        return False, f"Video is too long: {duration} seconds"

    if filesize and filesize > MAX_FILESIZE:
        return False, f"File is too large: {filesize} bytes"

    return True, None


def download_audio(url, output_base):
    if not shutil.which("ffmpeg"):
        raise RuntimeError("ffmpeg is required to convert downloaded audio to mp3.")

    mp3_path = f"{output_base}.mp3"

    run_ytdlp([
        "-P",
        TMP_DIR,
        "-f",
        YTDLP_FORMAT,
        "-x",
        "--prefer-ffmpeg",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "0",
        "-o",
        f"{output_base}.%(ext)s",
        url,
    ])

    if not os.path.exists(mp3_path):
        artifacts = ", ".join(os.path.basename(path) for path in glob.glob(f"{output_base}.*"))
        detail = f" Found: {artifacts}" if artifacts else ""
        raise RuntimeError(f"yt-dlp did not create an mp3 file.{detail}")

    return mp3_path


def authorize(authorization: str | None):
    if not WORKER_API_TOKEN:
        return

    expected = f"Bearer {WORKER_API_TOKEN}"
    if authorization != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid worker API token.",
        )


def process_job(job_id, url):
    file_path = None
    output_base = None

    try:
        print(f"[START] job_id={job_id}")

        info = get_video_info(url)
        video_title = str(info.get("title") or "").strip() or None
        valid, error = validate_video(info)
        if not valid:
            update_job(job_id, "FAILED", error=error, title=video_title)
            return

        update_job(job_id, "DOWNLOADING", title=video_title)

        file_id = str(uuid.uuid4())
        output_base = os.path.join(TMP_DIR, file_id)

        file_path = download_audio(url, output_base)

        update_job(job_id, "PROCESSING")

        key = f"{S3_OUTPUT_KEY_PREFIX}/{file_id}.mp3"
        s3_client.upload_file(
            file_path,
            S3_BUCKET,
            key,
            ExtraArgs={"ContentType": "audio/mpeg"},
        )

        if S3_REGION:
            s3_url = f"https://{S3_BUCKET}.s3.{S3_REGION}.amazonaws.com/{key}"
        else:
            s3_url = f"https://{S3_BUCKET}.s3.amazonaws.com/{key}"
        update_job(job_id, "DONE", s3_url=s3_url)

        print(f"[DONE] job_id={job_id}")

    except Exception as exception:
        print(f"[ERROR] job_id={job_id} error={exception}")

        try:
            update_job(job_id, "FAILED", error=str(exception))
        except Exception:
            pass

    finally:
        if file_path and os.path.exists(file_path):
            os.remove(file_path)
        if output_base:
            for artifact_path in glob.glob(f"{output_base}.*"):
                if os.path.exists(artifact_path):
                    os.remove(artifact_path)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    return job


@app.post("/jobs", status_code=status.HTTP_202_ACCEPTED)
def create_job(
    request: JobRequest,
    background_tasks: BackgroundTasks,
    authorization: Annotated[str | None, Header()] = None,
):
    authorize(authorization)
    save_job(request.job_id, "PENDING", url=str(request.url))
    background_tasks.add_task(process_job, request.job_id, str(request.url))
    return {"accepted": True, "jobId": request.job_id}
