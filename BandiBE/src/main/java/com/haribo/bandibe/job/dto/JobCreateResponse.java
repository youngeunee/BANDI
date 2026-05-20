package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;

public record JobCreateResponse(
        Long jobId,
        boolean reused,
        boolean skipLibrarySave,
        JobStatus status
) {
    public JobCreateResponse(Long jobId) {
        this(jobId, false, false, JobStatus.PENDING);
    }
}
