package com.haribo.bandibe.file.dto;

public record TestResourceInfoResponse(
        String resourcePath,
        String fileName,
        long size,
        String contentType
) {
}
