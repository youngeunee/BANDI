/** `GET /api/v1/me/scores` 응답 원소 (명세 기준) */
export type MeScoreDto = {
  id: number;
  jobId: number;
  scoreResultId?: number | null;
  partType?: string | null;
  displayName?: string | null;
  outputKey?: string | null;
  instrumentId?: string | null;
  fileName: string;
  title: string | null;
  sourceUrl: string;
  downloadUrl: string;
  downloadedAt: string;
  thumbnailUrl: string;
};
