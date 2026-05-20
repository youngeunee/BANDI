package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

public record WorkerJobStatusResponse(
        String jobId,
        String url,
        String title,
        JobStatus status,
        String stage,
        String s3Url,
        String thumbnailUrl,
        String errorMessage,
        @JsonProperty("results") List<ScoreResultRequest> scoreResults
) {
}
