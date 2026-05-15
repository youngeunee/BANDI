function trimTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/**
 * 서비스 공통 베이스 URL (`BASE_URL` 환경 변수).
 * OAuth, 브라우저 API 호출, Route Handler에서 백엔드로 프록시할 때 동일하게 사용합니다.
 *
 * Chrome 확장(`FE/extension`)은 이 값을 읽지 않습니다. 확장 전용 API 주소는
 * 확장 옵션 페이지의 `apiBaseUrl`(sync) 또는 코드 내 기본값을 사용합니다.
 */
export function getBasicUrl(): string | undefined {
  const raw = process.env.BASE_URL?.trim();
  return raw && raw.length > 0 ? trimTrailingSlash(raw) : undefined;
}
