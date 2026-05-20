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
  fileName: string;
  sourceUrl: string;
  downloadUrl: string;
  /** pdf.js 뷰어용 (`GET .../pdf`) */
  pdfViewUrl?: string;
  downloadedAt: string;
  thumbnailUrl: string;
  favorite?: boolean;
  favoritedAt?: string | null;
};

/** `PUT|DELETE /api/v1/me/scores/{scoreId}/favorite` */
export type FavoriteScoreDto = {
  id: number;
  favorite: boolean;
  favoritedAt: string | null;
};
