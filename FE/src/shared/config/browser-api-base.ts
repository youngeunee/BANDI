import { getBasicUrl } from "@/shared/config/env";

function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 클라이언트 `fetch`에 쓸 API 베이스(오리진).
 * 서버 컴포넌트에서 넘긴 `serverHint`가 있으면 그걸 쓰고, 없으면 `BASE_URL`(`getBasicUrl()`).
 */
export function resolveApiBaseUrl(serverHint?: string | null): string | undefined {
  const s = serverHint?.trim();
  if (s && s.length > 0) {
    return trimTrailingSlash(s);
  }
  return getBasicUrl();
}

export function joinApiBaseAndPath(baseUrl: string, path: string): string {
  const b = trimTrailingSlash(baseUrl);
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}
