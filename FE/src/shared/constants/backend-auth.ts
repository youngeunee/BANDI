/*
 * Storage keys used for the backend Google OAuth JWT.
 * Keep BACKEND_ACCESS_TOKEN_STORAGE_KEY aligned with extension/oauth-bridge.js.
 */
export const BACKEND_ACCESS_TOKEN_STORAGE_KEY = "bandiAccessToken";

export const BACKEND_USER_META_STORAGE_KEY = "bandiBackendUserMeta";

export const BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY = "bandiAccessTokenExpiresAt";

export const BACKEND_LOGIN_MARKER_COOKIE_NAME = "bandiBackendLoggedIn";

export const BACKEND_OAUTH_CALLBACK_SEARCH_KEYS = [
  "accessToken",
  "tokenType",
  "expiresIn",
  "userId",
  "email",
  "provider",
] as const;

export function writeBackendLoginMarkerCookie(expiresInSeconds?: number | null): void {
  if (typeof document === "undefined") {
    return;
  }
  const maxAge =
    typeof expiresInSeconds === "number" && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
      ? Math.floor(expiresInSeconds)
      : 60 * 60 * 3;
  document.cookie = `${BACKEND_LOGIN_MARKER_COOKIE_NAME}=1; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
}

export function clearBackendLoginMarkerCookie(): void {
  if (typeof document === "undefined") {
    return;
  }
  document.cookie = `${BACKEND_LOGIN_MARKER_COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export function getStoredBackendAccessTokenExpiresAt(): number | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = localStorage.getItem(BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY)?.trim();
    if (!raw) {
      return null;
    }
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function isStoredBackendAccessTokenExpired(now = Date.now()): boolean {
  const expiresAt = getStoredBackendAccessTokenExpiresAt();
  return expiresAt != null && expiresAt <= now;
}

export function hasBackendAccessTokenInBrowserStorage(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return Boolean(localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim()) &&
      !isStoredBackendAccessTokenExpired();
  } catch {
    return false;
  }
}

export function clearBackendAccessTokenInBrowserStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    localStorage.removeItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY);
    localStorage.removeItem(BACKEND_ACCESS_TOKEN_EXPIRES_AT_STORAGE_KEY);
    localStorage.removeItem(BACKEND_USER_META_STORAGE_KEY);
    clearBackendLoginMarkerCookie();
  } catch {
    /* noop */
  }
}
