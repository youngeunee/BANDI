package com.haribo.bandibe.job.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ScoreResultRequest(
        @NotBlank(message = "partType is required.")
        @Size(max = 50, message = "partType must be 50 characters or less.")
        String partType,

        @NotBlank(message = "displayName is required.")
        @Size(max = 255, message = "displayName must be 255 characters or less.")
        String displayName,

        @NotBlank(message = "fileName is required.")
        @Size(max = 255, message = "fileName must be 255 characters or less.")
        String fileName,

        @NotBlank(message = "s3Url is required.")
        @Size(max = 2048, message = "s3Url must be 2048 characters or less.")
        String s3Url,

        @Size(max = 2048, message = "thumbnailUrl must be 2048 characters or less.")
        String thumbnailUrl,

        @Size(max = 64, message = "outputKey must be 64 characters or less.")
        String outputKey
) {
}
