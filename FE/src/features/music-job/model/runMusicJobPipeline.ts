import type { JobResponseDto } from "../api/jobsApi.types";
import {
  createMusicJob,
  fetchMusicJobResultPresignedUrl,
  getMusicJob,
  saveMusicJobScoresToLibrary,
} from "../api/jobsApi";

const POLL_INTERVAL_MS = 2000;
const MAX_WAIT_MS = 15 * 60 * 1000;

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const id = setTimeout(() => {
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(id);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type MusicJobPipelineResult = {
  jobId: number;
  downloadUrl: string;
};

/**
 * 작업 생성 → 상태 폴링 → 완료 시 presigned URL 발급까지 한 번에 수행합니다.
 */
export async function runMusicJobPipeline(args: {
  baseUrl: string;
  sourceUrl: string;
  title?: string | null;
  accessToken?: string | null;
  signal?: AbortSignal;
  onJobUpdate?: (job: JobResponseDto) => void;
}): Promise<MusicJobPipelineResult> {
  const created = await createMusicJob({
    baseUrl: args.baseUrl,
    sourceUrl: args.sourceUrl,
    title: args.title,
    accessToken: args.accessToken,
    signal: args.signal,
  });
  const jobId = created.jobId;

  if (created.reused && created.status === "DONE") {
    const token = args.accessToken?.trim();
    if (token && !created.skipLibrarySave) {
      await saveMusicJobScoresToLibrary({
        baseUrl: args.baseUrl,
        jobId,
        accessToken: token,
        signal: args.signal,
      });
    }
    const { downloadUrl } = await fetchMusicJobResultPresignedUrl({
      baseUrl: args.baseUrl,
      jobId,
      accessToken: args.accessToken,
      signal: args.signal,
    });
    return { jobId, downloadUrl };
  }

  const deadline = Date.now() + MAX_WAIT_MS;

  while (Date.now() < deadline) {
    if (args.signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const job = await getMusicJob({
      baseUrl: args.baseUrl,
      jobId,
      accessToken: args.accessToken,
      signal: args.signal,
    });

    args.onJobUpdate?.(job);

    if (job.status === "FAILED") {
      const detail = job.errorMessage?.trim() || "악보 생성에 실패했습니다.";
      throw new Error(detail);
    }

    if (job.status === "DONE") {
      const token = args.accessToken?.trim();
      if (token) {
        await saveMusicJobScoresToLibrary({
          baseUrl: args.baseUrl,
          jobId,
          accessToken: token,
          signal: args.signal,
        });
      }

      const { downloadUrl } = await fetchMusicJobResultPresignedUrl({
        baseUrl: args.baseUrl,
        jobId,
        accessToken: args.accessToken,
        signal: args.signal,
      });
      return { jobId, downloadUrl };
    }

    await delay(POLL_INTERVAL_MS, args.signal);
  }

  throw new Error("악보 생성이 제한 시간 내에 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.");
}
