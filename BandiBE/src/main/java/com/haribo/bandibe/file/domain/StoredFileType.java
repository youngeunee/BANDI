package com.haribo.bandibe.file.domain;

import com.haribo.bandibe.file.exception.FileUploadException;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.util.StringUtils;

public enum StoredFileType {
    AUDIO("audio", Set.of("mp3", "m4a", "wav")),
    MIDI("midi", Set.of("mid", "midi")),
    PDF("pdf", Set.of("pdf")),
    MUSICXML("musicxml", Set.of("xml", "musicxml", "mxl"));

    private final String folderName;
    private final Set<String> allowedExtensions;

    StoredFileType(String folderName, Set<String> allowedExtensions) {
        this.folderName = folderName;
        this.allowedExtensions = allowedExtensions;
    }

    public String folderName() {
        return folderName;
    }

    public static StoredFileType resolve(String requestedFileType, String extension) {
        StoredFileType inferredFileType = fromExtension(extension);
        if (!StringUtils.hasText(requestedFileType)) {
            return inferredFileType;
        }

        StoredFileType fileType = fromValue(requestedFileType);
        if (!fileType.allowedExtensions.contains(normalizeToken(extension))) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_TYPE_MISMATCH",
                    "The requested file type does not match the file extension: " + requestedFileType
            );
        }
        return fileType;
    }

    public static StoredFileType fromValue(String value) {
        String normalizedValue = normalizeToken(value);
        return Arrays.stream(values())
                .filter(fileType -> normalizeToken(fileType.name()).equals(normalizedValue) || fileType.folderName.equals(normalizedValue))
                .findFirst()
                .orElseThrow(() -> new FileUploadException(
                        HttpStatus.BAD_REQUEST,
                        "FILE_TYPE_INVALID",
                        "Unsupported file type: " + value
                ));
    }

    public static StoredFileType fromExtension(String extension) {
        String normalizedExtension = normalizeToken(extension);
        return Arrays.stream(values())
                .filter(fileType -> fileType.allowedExtensions.contains(normalizedExtension))
                .findFirst()
                .orElseThrow(() -> new FileUploadException(
                        HttpStatus.BAD_REQUEST,
                        "FILE_TYPE_INVALID",
                        "Unsupported file extension for storage type: " + extension
                ));
    }

    private static String normalizeToken(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        return value.trim().toLowerCase(Locale.ROOT);
    }
}
