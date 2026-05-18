package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import java.util.List;

public record WorkerJobStatusResponse(
        String jobId,
        String url,
        JobStatus status,
        String s3Url,
        String thumbnailUrl,
        String errorMessage,
        List<ScoreResultRequest> results
) {
}
