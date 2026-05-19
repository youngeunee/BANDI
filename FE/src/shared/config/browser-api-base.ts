import { getBasicUrl, getPublicApiBaseUrl } from "@/shared/config/env";

function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 클라이언트 `fetch` / PDF 뷰어에 쓸 API 베이스(백엔드 오리진).
 * 1. 서버 컴포넌트에서 넘긴 `serverHint`
 * 2. 브라우저 `NEXT_PUBLIC_BASE_URL`
 * 3. `BASE_URL` (서버 번들)
 */
export function resolveApiBaseUrl(serverHint?: string | null): string | undefined {
  const s = serverHint?.trim();
  if (s && s.length > 0) {
    return trimTrailingSlash(s);
  }
  if (typeof window !== "undefined") {
    const pub = getPublicApiBaseUrl();
    if (pub) {
      return pub;
    }
  }
  return getBasicUrl();
}

export function joinApiBaseAndPath(baseUrl: string, path: string): string {
  return resolveApiAssetUrl(baseUrl, path);
}

/**
 * API 상대 경로(`/api/v1/...`)를 백엔드 절대 URL로 만듭니다.
 * base 없이 상대 경로만 쓰면 Next(3000)로 요청되어 PDF 로드가 실패합니다.
 */
export function resolveApiAssetUrl(
  baseUrl: string | undefined | null,
  downloadPathOrUrl: string,
): string {
  const path = downloadPathOrUrl.trim();
  if (!path) {
    throw new Error("download URL is empty");
  }
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const base = (baseUrl?.trim() || resolveApiBaseUrl() || "").replace(/\/$/, "");
  if (!base) {
    throw new Error(
      "API base URL is not configured. Set BASE_URL and NEXT_PUBLIC_BASE_URL in FE/.env (e.g. http://localhost:8080).",
    );
  }

  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
