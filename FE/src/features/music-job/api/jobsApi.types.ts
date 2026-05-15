export type JobStatusDto = "PENDING" | "DOWNLOADING" | "PROCESSING" | "DONE" | "FAILED";

export type JobCreateResponseDto = {
  jobId: number;
};

export type JobResponseDto = {
  id: number;
  url: string;
  status: JobStatusDto;
  s3Url: string | null;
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
