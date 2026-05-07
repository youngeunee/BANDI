package com.haribo.bandibe.file.dto;

public record TestResourceUploadRequest(
        String resourcePath,
        String domain,
        String contentType
) {
}
