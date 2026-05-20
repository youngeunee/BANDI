function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * API·OAuth 공통 베이스 URL (`FE/.env`의 `BASE_URL`).
 * 서버(SSR)·`FE/.env`·배포 컨테이너 런타임 `BASE_URL`에서 읽습니다.
 *
 * Chrome 확장(`FE/extension`)은 이 값을 읽지 않습니다.
 */
export function getBasicUrl(): string | undefined {
  const raw = process.env.BASE_URL?.trim();
  return raw && raw.length > 0 ? trimTrailingSlash(raw) : undefined;
}
