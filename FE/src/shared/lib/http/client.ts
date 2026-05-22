import { BACKEND_ACCESS_TOKEN_STORAGE_KEY } from "@/shared/constants/backend-auth";

import { HttpError } from "./error";

function buildAuthHeaders(): HeadersInit {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const token = localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim();
    if (!token) {
      return {};
    }
    return { Authorization: `Bearer ${token}` };
  } catch {
    return {};
  }
}

function parseJsonSafe(text: string): unknown {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function getErrorMessage(payload: unknown, fallback: string): string {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof (payload as { error: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }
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

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const payload = parseJsonSafe(text);

  if (!response.ok) {
    const message = getErrorMessage(
      payload,
      response.statusText || "Request failed",
    );
    throw new HttpError(message, response.status, undefined, {
      message,
      status: response.status,
    });
  }

  return payload as T;
}

/** 동일 출처 API용 클라이언트 — Next BFF `/api/*` → 백엔드 프록시 */
export const http = {
  postFormData: <T>(path: string, formData: FormData): Promise<T> =>
    fetch(path, {
      method: "POST",
      headers: buildAuthHeaders(),
      body: formData,
      cache: "no-store",
      credentials: "include",
    }).then(parseResponse<T>),
};