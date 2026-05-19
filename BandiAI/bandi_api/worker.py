from __future__ import annotations

import sys
import time

from bandi_api import config
from bandi_api.job_store import get_job, redis_client, update_job
from bandi_api.pipeline import run_pipeline
from bandi_api.s3_upload import upload_job_musicxml_results, upload_job_stem_results


def process_one(job_id: str) -> None:
    client = redis_client()
    job = get_job(client, job_id)
    if job is None:
        print(f"[bandi-ai-worker] missing job={job_id}", flush=True)
        return

    try:
        print(f"[bandi-ai-worker] picked job={job_id}", flush=True)
        update_job(client, job_id, status="PROCESSING", stage="STARTED")

        def on_stage(stage: str) -> None:
            print(f"[bandi-ai-worker] job={job_id} stage={stage}", flush=True)
            update_job(client, job_id, status="PROCESSING", stage=stage)

        analysis, outputs = run_pipeline(job, stage_callback=on_stage)
        update_job(client, job_id, status="PROCESSING", stage="UPLOADING_RESULT")
        job_dir = config.WORK_DIR / job_id
        musicxml_urls = upload_job_musicxml_results(job_id, job_dir, job, outputs)
        stem_urls = upload_job_stem_results(job_id, job_dir, job)
        pdf_urls = {
            name: url
            for name, url in musicxml_urls.items()
            if name.endswith("_pdf")
        }
        s3_url = pdf_urls.get("full_score_pdf") or next(iter(pdf_urls.values()), None)
        if s3_url is None:
            raise FileNotFoundError(f"No PDF result uploaded for job={job_id}.")
        response_outputs = {
            name: url
            for name, url in pdf_urls.items()
        }
        update_job(
            client,
            job_id,
            status="DONE",
            stage="DONE",
            s3_url=s3_url,
            analysis=analysis,
            outputs=response_outputs,
            stem_urls=stem_urls,
        )
        print(f"[bandi-ai-worker] done job={job_id}", flush=True)
    except Exception as exc:
        print(f"[bandi-ai-worker] failed job={job_id} error={exc}", flush=True)
        update_job(
            client,
            job_id,
            status="FAILED",
            stage="FAILED",
            error_message=str(exc),
        )


def run_forever() -> None:
    client = redis_client()
    print(f"[bandi-ai-worker] queue={config.REDIS_QUEUE_KEY}", flush=True)
    while True:
        item = client.blpop(config.REDIS_QUEUE_KEY, timeout=5)
        if item is None:
            continue
        _queue, job_id = item
        process_one(str(job_id))


if __name__ == "__main__":
    try:
        run_forever()
    except KeyboardInterrupt:
        sys.exit(0)
    except Exception as exc:
        print(f"[bandi-ai-worker] fatal: {exc}", file=sys.stderr, flush=True)
        time.sleep(1)
        raise
