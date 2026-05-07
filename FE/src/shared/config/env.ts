/** 서버 전용 백엔드 URL — 클라이언트 번들에 포함되지 않음 */
export function getServerApiBaseUrl(): string | undefined {
  const url = process.env.API_BASE_URL?.trim();
  return url && url.length > 0 ? url.replace(/\/$/, "") : undefined;
}