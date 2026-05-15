/** `GET /api/v1/me/scores` 응답 원소 (명세 기준) */
export type MeScoreDto = {
  id: number;
  jobId: number;
  fileName: string;
  sourceUrl: string;
  downloadUrl: string;
  downloadedAt: string;
  thumbnailUrl: string;
};
