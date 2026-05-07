package com.haribo.bandibe.file.dto;

public record FilePresignRequest(
        String originalFileName,
        String contentType,
        Long size,
        String domain,
        String fileType
) {
}
