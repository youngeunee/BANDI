import type { NextRequest } from "next/server";
import { handlers } from "@/auth";

type RouteContext = { params: Promise<{ nextauth: string[] }> };

function isLocalLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

function parseEnvOriginHost(raw: string | undefined): string | undefined {
  if (!raw?.trim()) {
    return undefined;
  }
  const trimmed = raw.trim();
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    return new URL(withScheme).hostname;
  } catch {
    return undefined;
  }
}

/**
 * `AUTH_URL` / `NEXTAUTH_URL`이 운영 도메인(예: https://bandi…)인데 요청은 localhost면
 * NextAuth 내부 `reqWithEnvURL`이 요청 origin을 바꿔 쿠키·콜백 URL이 어긋납니다.
 * 이 핸들러 한정으로 env를 잠시 제거해 실제 요청 URL을 쓰게 합니다.
 */
function suspendMismatchedAuthUrlForLocalhost(
  req: NextRequest,
): (() => void) | undefined {
  const requestHost = req.nextUrl.hostname;
  if (!isLocalLoopbackHost(requestHost)) {
    return undefined;
  }

  const envRaw = process.env.AUTH_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
  const envHost = parseEnvOriginHost(envRaw);
  if (!envHost) {
    return undefined;
  }

  const envIsLocal =
    envHost === "localhost" ||
    envHost === "127.0.0.1" ||
    envHost === "::1";

  if (envIsLocal) {
    return undefined;
  }

  const snapshot = {
    AUTH_URL: process.env.AUTH_URL,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
  };
  delete process.env.AUTH_URL;
  delete process.env.NEXTAUTH_URL;

  return () => {
    if (snapshot.AUTH_URL !== undefined) {
      process.env.AUTH_URL = snapshot.AUTH_URL;
    } else {
      delete process.env.AUTH_URL;
    }
    if (snapshot.NEXTAUTH_URL !== undefined) {
      process.env.NEXTAUTH_URL = snapshot.NEXTAUTH_URL;
    } else {
      delete process.env.NEXTAUTH_URL;
    }
  };
}

export async function GET(req: NextRequest, _ctx: RouteContext) {
  const restore = suspendMismatchedAuthUrlForLocalhost(req);
  try {
    return await handlers.GET(req);
  } finally {
    restore?.();
  }
}

export async function POST(req: NextRequest, _ctx: RouteContext) {
  const restore = suspendMismatchedAuthUrlForLocalhost(req);
  try {
    return await handlers.POST(req);
  } finally {
    restore?.();
  }
}
