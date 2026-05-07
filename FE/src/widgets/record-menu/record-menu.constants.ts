/** 레코드 메뉴 라벨 (회전 구간과 1:1 대응) */
export const RECORD_MENU_ITEMS = [
  "Producing Music Sheet",
  "Arranged for a band",
  "Performance feedback",
] as const;

/** `RECORD_MENU_ITEMS`와 동일 순서의 App Router 경로 */
export const RECORD_MENU_PATHS = [
  "/producing-music-sheet",
  "/arranged-for-a-band",
  "/performance-feedback",
] as const;

export type RecordMenuItemLabel = (typeof RECORD_MENU_ITEMS)[number];
export type RecordMenuPath = (typeof RECORD_MENU_PATHS)[number];

export function recordMenuIndexFromPathname(pathname: string): number {
  const idx = RECORD_MENU_PATHS.findIndex((p) => p === pathname);
  return idx === -1 ? 0 : idx;
}
