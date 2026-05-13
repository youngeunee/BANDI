/** `src/mock` PDF 한 건 (파일명이 고유 id) */
export type SheetListItem = {
  id: string;
  title: string;
  updatedAt: number;
  updatedAtLabel: string;
  favorited?: boolean;
  typeLabel: string;
  assetUrl: string;
};

export function sheetViewerPath(filename: string): string {
  return `/sheet/${encodeURIComponent(filename)}`;
}

export function mockPdfApiUrl(filename: string): string {
  return `/api/mock/pdf/${encodeURIComponent(filename)}`;
}
