package com.haribo.bandibe.file.dto;

public record FileUploadResponse(
        String originalFileName,
        String storedFileName,
        String domain,
        String contentType,
        long size,
        String fileType,
        String bucket,
        String key,
        String url
) {
}
