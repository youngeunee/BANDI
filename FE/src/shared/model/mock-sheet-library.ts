/** `src/mock` PDF 한 건 (파일명이 고유 id) */
export type SheetListItem = {
  id: string;
  title: string;
  updatedAt: number;
  updatedAtLabel: string;
  favorited?: boolean;
  typeLabel: string;
  /** 작업 원본 URL — 같은 값끼리 폴더로 묶음 */
  sourceUrl: string;
  assetUrl: string;
  /** 백엔드 등 Bearer가 필요한 원격 PDF일 때 pdf.js에 전달 */
  pdfHttpHeaders?: Record<string, string>;
  /** stem 재생용 — 내 악보(`me/scores`)에 연결된 job */
  jobId?: number | null;
  outputKey?: string | null;
  partType?: string | null;
};

export function sheetViewerPath(filename: string): string {
  return `/sheet/${encodeURIComponent(filename)}`;
}

export function mockPdfApiUrl(filename: string): string {
  return `/api/mock/pdf/${encodeURIComponent(filename)}`;
}
