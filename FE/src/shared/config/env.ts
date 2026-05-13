function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 서비스 공통 베이스 URL (예: `https://bandi.io.kr`).
 * OAuth 진입 URL, `redirect_uri` 기본값, API 베이스 등에 사용합니다.
 */
export function getBasicUrl(): string | undefined {
  const raw = process.env.BASE_URL?.trim();
  return raw && raw.length > 0 ? trimTrailingSlash(raw) : undefined;
}

/**
 * 서버에서 호출하는 백엔드 API 베이스.
 * `API_BASE_URL`이 있으면 우선, 없으면 `BASE_URL`과 동일하게 취급합니다.
 */
export function getServerApiBaseUrl(): string | undefined {
  const explicit = process.env.API_BASE_URL?.trim();
  if (explicit && explicit.length > 0) {
    return trimTrailingSlash(explicit);
  }
  return getBasicUrl();
}
