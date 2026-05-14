package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import java.time.LocalDateTime;

public record JobResponse(
        Long id,
        String url,
        JobStatus status,
        String s3Url,
        String thumbnailUrl,
        String resultPdfUrl,
        String thumbnailImageUrl,
        Long duration,
        String errorMessage,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {

    public static JobResponse from(MusicJob job) {
        return new JobResponse(
                job.getId(),
                job.getUrl(),
                job.getStatus(),
                job.getS3Url(),
                job.getThumbnailUrl(),
                job.getStatus() == JobStatus.DONE ? "/api/v1/jobs/" + job.getId() + "/result.pdf" : null,
                job.getStatus() == JobStatus.DONE && job.getThumbnailUrl() != null ? "/api/v1/jobs/" + job.getId() + "/thumbnail" : null,
                job.getDuration(),
                job.getErrorMessage(),
                job.getCreatedAt(),
                job.getUpdatedAt()
        );
    }
}
