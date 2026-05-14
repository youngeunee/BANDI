import { getBasicUrl } from "@/shared/config/env";

/**
 * Google OAuth 진입 URL (`redirect_uri` 쿼리 후 302 → Google).
 *
 * 우선순위:
 * 1. `NEXT_PUBLIC_AUTH_OAUTH_ENTRY` — 전체 URL (다른 도메인·경로로 덮어쓸 때)
 * 2. `BASIC_URL` + `GOOGLE_LOGIN_API_PATH` — `BASIC_URL`이 있으면 조합 (경로 생략 시 `/api/v1/login/google`)
 */
export function resolveGoogleOAuthLoginEntry(): string | undefined {
  const full = process.env.NEXT_PUBLIC_AUTH_OAUTH_ENTRY?.trim();
  if (full) {
    return full;
  }

  const base = getBasicUrl();
  if (!base) {
    return undefined;
  }

  const pathRaw = process.env.GOOGLE_LOGIN_API_PATH?.trim();
  const path = pathRaw && pathRaw.length > 0 ? pathRaw : "/api/v1/login/google";
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}
