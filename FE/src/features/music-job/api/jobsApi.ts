import { joinApiBaseAndPath } from "@/shared/config/browser-api-base";
import { HttpError } from "@/shared/lib/http/error";

import type { JobCreateResponseDto, JobResponseDto, JobStatusDto, PresignedDownloadResponseDto } from "./jobsApi.types";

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
  accessToken?: string | null;
  signal?: AbortSignal;
}): Promise<JobCreateResponseDto> {
  const url = joinApiBaseAndPath(args.baseUrl, JOBS_BASE);
  const res = await fetch(url, {
    method: "POST",
    headers: buildHeaders(args.accessToken ?? null, { "Content-Type": "application/json" }),
    body: JSON.stringify({ url: args.sourceUrl }),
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

  return { jobId: payload.jobId };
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
 * PDF presigned URL 발급. 인증 시 내 악보 저장 이력이 함께 기록됩니다.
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
