/** `GET /api/v1/me/scores` 응답 원소 (명세 기준) */
export type MeScoreDto = {
  id: number;
  jobId: number;
  scoreResultId?: number | null;
  /** YouTube/작업 곡 제목 */
  jobTitle?: string | null;
  partType?: string | null;
  displayName?: string | null;
  outputKey?: string | null;
  instrumentId?: string | null;
  /** 표시용 곡 제목 (있으면 우선) */
  title?: string | null;
  fileName: string;
  sourceUrl: string;
  downloadUrl: string;
  /** pdf.js 뷰어용 (`GET .../pdf`) */
  pdfViewUrl?: string;
  downloadedAt: string;
  thumbnailUrl: string;
};
