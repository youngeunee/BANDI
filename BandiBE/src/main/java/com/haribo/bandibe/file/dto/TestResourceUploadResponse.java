package com.haribo.bandibe.file.dto;

public record TestResourceUploadResponse(
        String resourcePath,
        String tempKey,
        int uploadStatus,
        FileUploadResponse file
) {
}
