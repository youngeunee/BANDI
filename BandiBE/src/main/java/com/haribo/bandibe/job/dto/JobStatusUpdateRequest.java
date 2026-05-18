package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.JobStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import jakarta.validation.Valid;
import java.util.List;

public record JobStatusUpdateRequest(
        @NotNull(message = "status is required.")
        JobStatus status,

        @Size(max = 2048, message = "s3Url must be 2048 characters or less.")
        String s3Url,

        @Size(max = 2048, message = "thumbnailUrl must be 2048 characters or less.")
        String thumbnailUrl,

        @PositiveOrZero(message = "duration must be greater than or equal to 0.")
        Long duration,

        @Size(max = 2000, message = "errorMessage must be 2000 characters or less.")
        String errorMessage,

        @Valid
        List<ScoreResultRequest> results
) {
}
