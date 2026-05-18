/**
 * 백엔드 Google OAuth 콜백이 URL 쿼리로 넘기는 JWT를 웹에서 저장할 때 사용하는 키.
 * `extension/oauth-bridge.js`의 `BANDI_ACCESS_TOKEN_KEY`와 동일하게 맞춰 두었습니다.
 */
export const BACKEND_ACCESS_TOKEN_STORAGE_KEY = "bandiAccessToken";

/** `accessToken`과 함께 콜백 URL에 있던 `userId`·`email`을 로그인 후 표시용으로만 저장 */
export const BACKEND_USER_META_STORAGE_KEY = "bandiBackendUserMeta";

/** 백엔드 콜백 후 주소창에서 제거할 쿼리 이름 (토큰이 노출된 채로 남지 않게) */
export const BACKEND_OAUTH_CALLBACK_SEARCH_KEYS = [
  "accessToken",
  "tokenType",
  "expiresIn",
  "userId",
  "email",
  "provider",
] as const;

export function hasBackendAccessTokenInBrowserStorage(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return Boolean(localStorage.getItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY)?.trim());
  } catch {
    return false;
  }
}

/** 만료·서명 불일치 등으로 API가 401을 반환했을 때 호출 */
export function clearBackendAccessTokenInBrowserStorage(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    localStorage.removeItem(BACKEND_ACCESS_TOKEN_STORAGE_KEY);
    localStorage.removeItem(BACKEND_USER_META_STORAGE_KEY);
  } catch {
    /* */
  }
}
