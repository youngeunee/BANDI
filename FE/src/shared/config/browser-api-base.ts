function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 브라우저에서 백엔드 API 호출 시 사용할 베이스(오리진).
 * `NEXT_PUBLIC_API_BASE_URL` 우선, 없으면 `NEXT_PUBLIC_BASE_URL`.
 */
export function getBrowserApiBaseUrl(): string | undefined {
  const explicit = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  const fallback = process.env.NEXT_PUBLIC_BASE_URL?.trim();
  const raw = explicit && explicit.length > 0 ? explicit : fallback;
  if (!raw) {
    return undefined;
  }
  return trimTrailingSlash(raw);
}

/**
 * 서버 컴포넌트에서 넘긴 `API_BASE_URL` / `BASE_URL`을 우선하고,
 * 없을 때만 `NEXT_PUBLIC_*`를 사용합니다. (클라이언트 전용 env 누락 보완)
 */
export function resolveApiBaseUrl(serverHint?: string | null): string | undefined {
  const s = serverHint?.trim();
  if (s && s.length > 0) {
    return trimTrailingSlash(s);
  }
  return getBrowserApiBaseUrl();
}

export function joinApiBaseAndPath(baseUrl: string, path: string): string {
  const b = trimTrailingSlash(baseUrl);
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}
