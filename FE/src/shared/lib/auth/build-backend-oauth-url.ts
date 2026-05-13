/**
 * 백엔드 명세: OAuth 시작 URL에 `redirect_uri`(필수, String, non-null) 쿼리를 붙이면
 * 응답 `302 Found`, `Location: {Google OAuth 인증 URL}`.
 * `entry`는 `https://...` 형태의 절대 URL을 권장합니다.
 */
export function buildBackendGoogleOAuthStartUrl(entry: string, redirectUri: string): string {
  const u = new URL(entry.trim());
  u.searchParams.set("redirect_uri", redirectUri);
  return u.toString();
}
