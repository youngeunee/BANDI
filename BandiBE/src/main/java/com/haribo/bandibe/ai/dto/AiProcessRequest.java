package com.haribo.bandibe.ai.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiProcessRequest(
        @NotBlank(message = "bucket is required.")
        @Size(max = 255, message = "bucket must be 255 characters or less.")
        String bucket,

        @NotBlank(message = "key is required.")
        @Size(max = 1024, message = "key must be 1024 characters or less.")
        String key
) {
}
