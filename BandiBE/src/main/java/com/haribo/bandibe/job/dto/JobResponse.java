package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public record JobResponse(
        Long id,
        String url,
        String title,
        JobStatus status,
        // RunPod AI 파이프라인 단계 (예: TRANSCRIBING_PARTS)
        String stage,
        String s3Url,
        Map<String, String> outputs,
        String thumbnailUrl,
        String resultPdfUrl,
        String thumbnailImageUrl,
        List<ScoreResultResponse> results,
        Long duration,
        String errorMessage,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {

    public static JobResponse from(MusicJob job) {
        return from(job, List.of());
    }

    public static JobResponse from(MusicJob job, List<ScoreResult> results) {
        return from(job, results, null);
    }

    public static JobResponse from(MusicJob job, List<ScoreResult> results, String stage) {
        return new JobResponse(
                job.getId(),
                job.getUrl(),
                job.getTitle(),
                job.getStatus(),
                stage,
                job.getS3Url(),
                JobOutputsCodec.deserialize(job.getOutputsJson()),
                job.getThumbnailUrl(),
                job.getStatus() == JobStatus.DONE && job.getS3Url() != null && !job.getS3Url().isBlank()
                        ? "/api/v1/jobs/" + job.getId() + "/result.pdf"
                        : null,
                job.getStatus() == JobStatus.DONE && job.getThumbnailUrl() != null
                        ? "/api/v1/jobs/" + job.getId() + "/thumbnail"
                        : null,
                results.stream().map(ScoreResultResponse::from).toList(),
                job.getDuration(),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getUpdatedAt()
        );
    }
}
