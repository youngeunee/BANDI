package com.haribo.bandibe.ai.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiUrlProcessRequest(
        @NotBlank(message = "url is required.")
        @Size(max = 2048, message = "url must be 2048 characters or less.")
        String url
) {
}
