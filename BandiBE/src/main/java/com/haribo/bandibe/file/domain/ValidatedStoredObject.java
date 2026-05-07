package com.haribo.bandibe.file.domain;

public record ValidatedStoredObject(
        String originalFileName,
        String storedFileName,
        String domain,
        String extension,
        String contentType,
        long size,
        StoredFileType fileType
) {
}
