package com.haribo.bandibe.job.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record JobCreateRequest(
        @NotBlank(message = "url is required.")
        @Size(max = 2048, message = "url must be 2048 characters or less.")
        String url,
        @Size(max = 512, message = "title must be 512 characters or less.")
        String title
) {
}
