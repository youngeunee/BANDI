import { HttpError } from "@/shared/lib/http/error";
import { joinApiBaseAndPath } from "@/shared/config/browser-api-base";

import type { FavoriteScoreDto, MeScoreDto } from "./myScores.types";

const SCORES_PATH = "/api/v1/me/scores";

async function scoreRequest<T>(args: {
  baseUrl: string;
  accessToken: string;
  path: string;
  method: "GET" | "PUT" | "DELETE";
}): Promise<T> {
  const url = joinApiBaseAndPath(args.baseUrl, args.path);
  const token = args.accessToken.trim();
  const res = await fetch(url, {
    method: args.method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const text = await res.text();
  const payload = parseJsonSafe(text);

  if (!res.ok) {
    const msg = messageFromBody(payload, res.statusText || "Request failed");
    const code =
      payload && typeof payload === "object" && "code" in payload && typeof (payload as { code: unknown }).code === "string"
        ? (payload as { code: string }).code
        : undefined;
    throw new HttpError(msg, res.status, code);
  }

  return payload as T;
}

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

/**
 * 로그인 사용자 저장 악보 목록 (`Authorization: Bearer` 필요).
 * @see GET `/api/v1/me/scores`
 */
export async function fetchMyScores(args: {
  baseUrl: string;
  accessToken: string;
}): Promise<MeScoreDto[]> {
  const payload = await scoreRequest<unknown>({
    baseUrl: args.baseUrl,
    accessToken: args.accessToken,
    path: SCORES_PATH,
    method: "GET",
  });

  if (!Array.isArray(payload)) {
    throw new HttpError("Unexpected response shape", 500);
  }

  return payload as MeScoreDto[];
}

/**
 * @see PUT `/api/v1/me/scores/{scoreId}/favorite`
 */
export async function markScoreFavorite(args: {
  baseUrl: string;
  accessToken: string;
  scoreId: number;
}): Promise<FavoriteScoreDto> {
  return scoreRequest<FavoriteScoreDto>({
    baseUrl: args.baseUrl,
    accessToken: args.accessToken,
    path: `${SCORES_PATH}/${args.scoreId}/favorite`,
    method: "PUT",
  });
}

/**
 * @see DELETE `/api/v1/me/scores/{scoreId}/favorite`
 */
export async function unmarkScoreFavorite(args: {
  baseUrl: string;
  accessToken: string;
  scoreId: number;
}): Promise<FavoriteScoreDto> {
  return scoreRequest<FavoriteScoreDto>({
    baseUrl: args.baseUrl,
    accessToken: args.accessToken,
    path: `${SCORES_PATH}/${args.scoreId}/favorite`,
    method: "DELETE",
  });
}
