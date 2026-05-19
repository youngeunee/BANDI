package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import java.util.Map;

public record AiJobStatusResponse(
        String jobId,
        String url,
        JobStatus status,
        String stage,
        String s3Url,
        String errorMessage,
        Map<String, String> outputs,
        Map<String, String> stemUrls
) {
}
