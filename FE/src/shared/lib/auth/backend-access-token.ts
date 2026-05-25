import { joinApiBaseAndPath } from "@/shared/config/browser-api-base";
import {
  BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY,
  BACKEND_ACCESS_TOKEN_STORAGE_KEY,
  BACKEND_USER_META_STORAGE_KEY,
  clearBackendAccessTokenInBrowserStorage,
  isStoredBackendAccessTokenExpired,
  writeBackendLoginMarkerCookie,
} from "@/shared/constants/backend-auth";

type RefreshResponse = {
  accessToken?: unknown;
  tokenType?: unknown;
  expiresIn?: unknown;
  userId?: unknown;
  email?: unknown;
};

function readStoredAccessToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    if (isStoredBackendAccessTokenExpired()) {
      return null;
    }
    const token = localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim();
    return token || null;
  } catch {
    return null;
  }
}

export function storeBackendAccessToken(payload: RefreshResponse): string | null {
  if (typeof window === "undefined" || typeof payload.accessToken !== "string") {
    return null;
  }
  const token = payload.accessToken.trim();
  if (!token) {
    return null;
  }

  const expiresIn =
    typeof payload.expiresIn === "number" && Number.isFinite(payload.expiresIn)
      ? payload.expiresIn
      : null;

  localStorage.setItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY, token);
  if (expiresIn != null && expiresIn > 0) {
    localStorage.setItem(
      BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY,
      String(Date.now() + Math.floor(expiresIn) * 1000),
    );
  } else {
    localStorage.removeItem(BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY);
  }

  const userId = payload.userId == null ? "" : String(payload.userId).trim();
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  if (userId || email) {
    localStorage.setItem(
      BACKEND_USER_META_STORAGE_KEY,
      JSON.stringify({ userId: userId || undefined, email: email || undefined }),
    );
  }
  writeBackendLoginMarkerCookie(expiresIn);
  return token;
}

export async function getValidBackendAccessToken(baseUrl: string): Promise<string | null> {
  const current = readStoredAccessToken();
  if (current) {
    return current;
  }

  try {
    const res = await fetch(joinApiBaseAndPath(baseUrl, "/api/v1/auth/refresh"), {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      clearBackendAccessTokenInBrowserStorage();
      return null;
    }
    const payload = (await res.json()) as RefreshResponse;
    return storeBackendAccessToken(payload);
  } catch {
    return null;
  }
}
