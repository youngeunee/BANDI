/** 로컬 개발 호스트인지 (OAuth 리다이렉트를 운영 URL로 보내지 않기 위함) */
export function isLocalDevHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function hostnameFromHostHeader(host: string): string {
  const trimmed = (host.trim().split(/\s*,\s*/)[0] ?? "").trim();
  if (!trimmed) {
    return "";
  }
  try {
    return new URL(`http://${trimmed}`).hostname;
  } catch {
    const colon = trimmed.lastIndexOf(":");
    if (colon > 0 && !trimmed.includes("]")) {
      return trimmed.slice(0, colon);
    }
    return trimmed;
  }
}

/**
 * Next 서버 `headers()` 기준으로, 로컬로 접속 중이면 공개 origin (스킴+호스트+포트)만 반환.
 * 운영 등에서는 `undefined`를 반환해 env(`BASE_URL` 등)를 그대로 쓰게 둡니다.
 */
export function resolveLocalPublicOriginFromHeaders(headerList: Headers): string | undefined {
  const rawForwarded = headerList.get("x-forwarded-host");
  const primaryForwardedHost = rawForwarded?.split(",")[0]?.trim();
  const host = primaryForwardedHost || headerList.get("host") || "";
  if (!host) {
    return undefined;
  }

  const hostname = hostnameFromHostHeader(host);
  if (!isLocalDevHostname(hostname)) {
    return undefined;
  }

  const rawProto = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const proto = rawProto === "https" || rawProto === "http" ? rawProto : "http";
  return `${proto}://${host}`;
}

/** 브라우저에서 로컬 호스트면 `origin/` (백엔드 OAuth `redirect_uri` 기본값). */
export function getBrowserLocalOAuthRedirectRoot(): string | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  if (!isLocalDevHostname(window.location.hostname)) {
    return undefined;
  }
  return `${window.location.origin}/`;
}
