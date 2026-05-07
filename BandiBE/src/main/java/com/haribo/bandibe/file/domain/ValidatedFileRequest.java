package com.haribo.bandibe.file.domain;

public record ValidatedFileRequest(
        String originalFileName,
        String sanitizedFileName,
        String extension,
        String contentType,
        long size,
        String domain,
        StoredFileType fileType
) {
}
