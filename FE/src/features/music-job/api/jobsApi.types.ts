export type JobStatusDto = "PENDING" | "DOWNLOADING" | "PROCESSING" | "DONE" | "FAILED";

export type JobCreateResponseDto = {
  jobId: number;
  reused?: boolean;
  skipLibrarySave?: boolean;
  status?: JobStatusDto;
};

export type JobResponseDto = {
  id: number;
  url: string;
  status: JobStatusDto;
  s3Url: string | null;
  /** PDF·stem URL 맵 (`stem_*` 포함) */
  outputs?: Record<string, string> | null;
  thumbnailUrl: string | null;
  resultPdfUrl: string | null;
  thumbnailImageUrl: string | null;
  duration: number | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PresignedDownloadResponseDto = {
  downloadUrl: string;
};

export type JobLibrarySaveResponseDto = {
  savedCount: number;
};
