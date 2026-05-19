function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 서비스 공통 베이스 URL.
 * - 서버: `BASE_URL`
 * - 브라우저(클라이언트 컴포넌트): `NEXT_PUBLIC_BASE_URL` (없으면 `BASE_URL`)
 *
 * Chrome 확장(`FE/extension`)은 이 값을 읽지 않습니다.
 */
export function getBasicUrl(): string | undefined {
  const raw =
    process.env.BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_BASE_URL?.trim();
  return raw && raw.length > 0 ? trimTrailingSlash(raw) : undefined;
}

/** 브라우저 전용 — `NEXT_PUBLIC_BASE_URL` 우선 */
export function getPublicApiBaseUrl(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_BASE_URL?.trim() || process.env.BASE_URL?.trim();
  return raw && raw.length > 0 ? trimTrailingSlash(raw) : undefined;
}
