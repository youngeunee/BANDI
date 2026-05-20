import { joinApiBaseAndPath } from "@/shared/config/browser-api-base";
import { HttpError } from "@/shared/lib/http/error";

import type {
  JobCreateResponseDto,
  JobLibrarySaveResponseDto,
  JobResponseDto,
  JobStatusDto,
  PresignedDownloadResponseDto,
} from "./jobsApi.types";

const JOBS_BASE = "/api/v1/jobs";

function parseJsonSafe(text: string): unknown {
  if (!text.trim()) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function messageFromBody(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof (payload as { message: unknown }).message === "string"
  ) {
    return (payload as { message: string }).message;
  }
  return fallback;
}

function buildHeaders(accessToken: string | null | undefined, extra: Record<string, string> = {}): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...extra,
  };
  const t = accessToken?.trim();
  if (t) {
    headers.Authorization = `Bearer ${t}`;
  }
  return headers;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function isJobStatus(v: unknown): v is JobStatusDto {
  return (
    v === "PENDING" ||
    v === "DOWNLOADING" ||
    v === "PROCESSING" ||
    v === "DONE" ||
    v === "FAILED"
  );
}

function parseJobResponse(payload: unknown): JobResponseDto {
  if (!isRecord(payload)) {
    throw new HttpError("Unexpected job response shape", 500);
  }
  const status = payload.status;
  if (!isJobStatus(status)) {
    throw new HttpError("Unexpected job status in response", 500);
  }
  const id = payload.id;
  const url = payload.url;
  if (typeof id !== "number" || typeof url !== "string") {
    throw new HttpError("Unexpected job response shape", 500);
  }
  return payload as unknown as JobResponseDto;
}

/**
 * @see POST `/api/v1/jobs`
 */
export async function createMusicJob(args: {
  baseUrl: string;
  sourceUrl: string;
  title?: string | null;
  accessToken?: string | null;
  signal?: AbortSignal;
}): Promise<JobCreateResponseDto> {
  const url = joinApiBaseAndPath(args.baseUrl, JOBS_BASE);
  const body: { url: string; title?: string } = { url: args.sourceUrl };
  const trimmedTitle = args.title?.trim();
  if (trimmedTitle) {
    body.title = trimmedTitle;
  }
  const res = await fetch(url, {
    method: "POST",
    headers: buildHeaders(args.accessToken ?? null, { "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    cache: "no-store",
    signal: args.signal,
  });

  const text = await res.text();
  const payload = parseJsonSafe(text);

  if (!res.ok) {
    const msg = messageFromBody(payload, res.statusText || "Request failed");
    const code =
      isRecord(payload) && typeof payload.code === "string" ? payload.code : undefined;
    throw new HttpError(msg, res.status, code);
  }

  if (!isRecord(payload) || typeof payload.jobId !== "number") {
    throw new HttpError("Unexpected response shape", res.status);
  }

  const reused = payload.reused === true;
  const skipLibrarySave = payload.skipLibrarySave === true;
  const status =
    typeof payload.status === "string" && isJobStatus(payload.status) ? payload.status : undefined;

  return { jobId: payload.jobId, reused, skipLibrarySave, status };
}

/**
 * @see GET `/api/v1/jobs/{jobId}`
 */
export async function getMusicJob(args: {
  baseUrl: string;
  jobId: number;
  accessToken?: string | null;
  signal?: AbortSignal;
}): Promise<JobResponseDto> {
  const url = joinApiBaseAndPath(args.baseUrl, `${JOBS_BASE}/${args.jobId}`);
  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(args.accessToken ?? null),
    cache: "no-store",
    signal: args.signal,
  });

  const text = await res.text();
  const payload = parseJsonSafe(text);

  if (!res.ok) {
    const msg = messageFromBody(payload, res.statusText || "Request failed");
    const code =
      isRecord(payload) && typeof payload.code === "string" ? payload.code : undefined;
    throw new HttpError(msg, res.status, code);
  }

  return parseJobResponse(payload);
}

/**
 * job outputs의 모든 악보 파트를 내 악보에 저장합니다.
 * @see POST `/api/v1/jobs/{jobId}/library`
 */
export async function saveMusicJobScoresToLibrary(args: {
  baseUrl: string;
  jobId: number;
  accessToken: string;
  signal?: AbortSignal;
}): Promise<JobLibrarySaveResponseDto> {
  const token = args.accessToken.trim();
  if (!token) {
    throw new HttpError("Login is required to save scores.", 401);
  }

  const url = joinApiBaseAndPath(args.baseUrl, `${JOBS_BASE}/${args.jobId}/library`);
  const res = await fetch(url, {
    method: "POST",
    headers: buildHeaders(token),
    cache: "no-store",
    signal: args.signal,
  });

  const text = await res.text();
  const payload = parseJsonSafe(text);

  if (!res.ok) {
    const msg = messageFromBody(payload, res.statusText || "Request failed");
    const code =
      isRecord(payload) && typeof payload.code === "string" ? payload.code : undefined;
    throw new HttpError(msg, res.status, code);
  }

  const savedCount =
    isRecord(payload) && typeof payload.savedCount === "number"
      ? payload.savedCount
      : isRecord(payload) && typeof payload.saved_count === "number"
        ? payload.saved_count
        : null;

  if (savedCount == null) {
    throw new HttpError("Unexpected response shape", res.status);
  }
  if (savedCount < 1) {
    throw new HttpError("저장할 악보 결과가 없습니다. 작업이 완료된 뒤 잠시 후 다시 시도해 주세요.", res.status);
  }

  return { savedCount };
}

/**
 * PDF presigned URL 발급 (대표 결과 다운로드용, 내 악보 저장은 `/library` 사용).
 * @see GET `/api/v1/jobs/{jobId}/result-url`
 */
export async function fetchMusicJobResultPresignedUrl(args: {
  baseUrl: string;
  jobId: number;
  accessToken?: string | null;
  signal?: AbortSignal;
}): Promise<PresignedDownloadResponseDto> {
  const url = joinApiBaseAndPath(args.baseUrl, `${JOBS_BASE}/${args.jobId}/result-url`);
  const res = await fetch(url, {
    method: "GET",
    headers: buildHeaders(args.accessToken ?? null),
    cache: "no-store",
    signal: args.signal,
  });

  const text = await res.text();
  const payload = parseJsonSafe(text);

  if (!res.ok) {
    const msg = messageFromBody(payload, res.statusText || "Request failed");
    const code =
      isRecord(payload) && typeof payload.code === "string" ? payload.code : undefined;
    throw new HttpError(msg, res.status, code);
  }

  if (!isRecord(payload) || typeof payload.downloadUrl !== "string") {
    throw new HttpError("Unexpected response shape", res.status);
  }

  return { downloadUrl: payload.downloadUrl };
}
