package com.haribo.bandibe.file.service;

import com.haribo.bandibe.file.config.FileUploadProperties;
import com.haribo.bandibe.file.domain.StoredFileType;
import com.haribo.bandibe.file.domain.ValidatedFileRequest;
import com.haribo.bandibe.file.domain.ValidatedStoredObject;
import com.haribo.bandibe.file.dto.FilePresignRequest;
import com.haribo.bandibe.file.exception.FileUploadException;
import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;

@Service
public class FileValidationService {

    private static final int MAX_BASE_NAME_LENGTH = 120;
    private static final String DEFAULT_FILE_NAME = "file";
    private static final String METADATA_ORIGINAL_FILE_NAME = "original-file-name";
    private static final String METADATA_DOMAIN = "domain";
    private static final String METADATA_EXPECTED_SIZE = "expected-size";
    private static final String METADATA_EXPECTED_CONTENT_TYPE = "expected-content-type";
    private static final String METADATA_FILE_TYPE = "file-type";
    private static final String DEFAULT_DOMAIN = "default";

    private final FileUploadProperties fileUploadProperties;

    public FileValidationService(FileUploadProperties fileUploadProperties) {
        this.fileUploadProperties = fileUploadProperties;
    }

    public ValidatedFileRequest validatePresignRequest(FilePresignRequest request) {
        if (request == null) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_REQUEST_INVALID", "Upload request body is required.");
        }

        if (request.size() == null || request.size() <= 0) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_SIZE_INVALID", "File size must be greater than zero.");
        }
        validateFileSize(request.size());

        String originalFileName = StringUtils.hasText(request.originalFileName())
                ? request.originalFileName()
                : DEFAULT_FILE_NAME;
        String sanitizedFileName = sanitizeFileName(originalFileName);
        String extension = extractExtension(sanitizedFileName);
        Set<String> allowedMimeTypes = fileUploadProperties.getAllowedMimeTypes(extension);

        if (allowedMimeTypes.isEmpty()) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_EXTENSION_INVALID",
                    "Unsupported file extension: " + extension
            );
        }

        String contentType = validateDeclaredMimeType(allowedMimeTypes, request.contentType());
        String domain = sanitizeDomain(request.domain());
        StoredFileType fileType = StoredFileType.resolve(request.fileType(), extension);

        return new ValidatedFileRequest(originalFileName, sanitizedFileName, extension, contentType, request.size(), domain, fileType);
    }

    public ValidatedStoredObject validateUploadedObject(String key, HeadObjectResponse headObjectResponse) {
        if (headObjectResponse == null) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_OBJECT_MISSING", "Uploaded object metadata is required.");
        }

        long size = headObjectResponse.contentLength();
        validateFileSize(size);

        String extension = extractExtension(key);
        Set<String> allowedMimeTypes = fileUploadProperties.getAllowedMimeTypes(extension);
        if (allowedMimeTypes.isEmpty()) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_EXTENSION_INVALID",
                    "Unsupported file extension: " + extension
            );
        }

        String contentType = normalizeMimeType(headObjectResponse.contentType());
        if (!StringUtils.hasText(contentType) || !allowedMimeTypes.contains(contentType)) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_MIME_INVALID",
                    "Uploaded object content type is not allowed: " + contentType
            );
        }

        Map<String, String> metadata = headObjectResponse.metadata();
        String originalFileName = metadata == null ? null : metadata.get(METADATA_ORIGINAL_FILE_NAME);
        String domain = metadata == null ? null : metadata.get(METADATA_DOMAIN);
        String expectedSize = metadata == null ? null : metadata.get(METADATA_EXPECTED_SIZE);
        String expectedContentType = metadata == null ? null : metadata.get(METADATA_EXPECTED_CONTENT_TYPE);
        String requestedFileType = metadata == null ? null : metadata.get(METADATA_FILE_TYPE);

        if (StringUtils.hasText(expectedSize)) {
            long requestedSize;
            try {
                requestedSize = Long.parseLong(expectedSize);
            } catch (NumberFormatException exception) {
                throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_SIZE_INVALID", "Uploaded object metadata contains an invalid size value.");
            }

            if (size != requestedSize) {
                throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_SIZE_MISMATCH", "Uploaded object size does not match the requested size.");
            }
        }

        if (StringUtils.hasText(expectedContentType) && !contentType.equals(normalizeMimeType(expectedContentType))) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_MIME_INVALID", "Uploaded object content type does not match the requested content type.");
        }

        String storedFileName = extractLeafName(key);
        StoredFileType fileType = StoredFileType.resolve(requestedFileType, extension);
        return new ValidatedStoredObject(
                StringUtils.hasText(originalFileName) ? originalFileName : storedFileName,
                storedFileName,
                StringUtils.hasText(domain) ? domain : extractDomainFromKey(key),
                extension,
                contentType,
                size,
                fileType
        );
    }

    public Map<String, String> buildSignedMetadata(ValidatedFileRequest validatedFileRequest) {
        return Map.of(
                METADATA_ORIGINAL_FILE_NAME, validatedFileRequest.originalFileName(),
                METADATA_DOMAIN, validatedFileRequest.domain(),
                METADATA_EXPECTED_SIZE, String.valueOf(validatedFileRequest.size()),
                METADATA_EXPECTED_CONTENT_TYPE, validatedFileRequest.contentType(),
                METADATA_FILE_TYPE, validatedFileRequest.fileType().folderName()
        );
    }

    public String extractExtension(String fileName) {
        int extensionDelimiter = fileName.lastIndexOf('.');
        if (extensionDelimiter < 0 || extensionDelimiter == fileName.length() - 1) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_EXTENSION_MISSING", "File extension is required.");
        }
        return fileName.substring(extensionDelimiter + 1).toLowerCase(Locale.ROOT);
    }

    private void validateFileSize(long size) {
        if (size <= 0) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_SIZE_INVALID", "File size must be greater than zero.");
        }

        long maxSize = fileUploadProperties.getMaxSize().toBytes();
        if (size > maxSize) {
            throw new FileUploadException(
                    HttpStatus.PAYLOAD_TOO_LARGE,
                    "FILE_SIZE_EXCEEDED",
                    "File size exceeds the maximum allowed size: " + fileUploadProperties.getMaxSize()
            );
        }
    }

    private String sanitizeFileName(String originalFileName) {
        String fileName = extractLeafName(originalFileName);
        String normalized = Normalizer.normalize(fileName, Normalizer.Form.NFKC);

        int extensionDelimiter = normalized.lastIndexOf('.');
        String rawBaseName = extensionDelimiter >= 0 ? normalized.substring(0, extensionDelimiter) : normalized;
        String rawExtension = extensionDelimiter >= 0 ? normalized.substring(extensionDelimiter + 1) : "";

        String baseName = rawBaseName.trim()
                .replaceAll("\\s+", "-")
                .replaceAll("[\\p{Cntrl}\\\\/:*?\"<>|]", "")
                .replaceAll("[^\\p{L}\\p{Nd}._-]", "-")
                .replaceAll("-{2,}", "-")
                .replaceAll("^[._-]+|[._-]+$", "");

        String extension = rawExtension.trim()
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]", "");

        if (!StringUtils.hasText(baseName)) {
            baseName = DEFAULT_FILE_NAME;
        }

        if (baseName.length() > MAX_BASE_NAME_LENGTH) {
            baseName = baseName.substring(0, MAX_BASE_NAME_LENGTH);
        }

        if (!StringUtils.hasText(extension)) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_EXTENSION_MISSING", "File extension is required.");
        }

        return baseName + "." + extension;
    }

    private String extractLeafName(String originalFileName) {
        String normalized = originalFileName.replace("\\", "/");
        int lastSlash = normalized.lastIndexOf('/');
        return lastSlash >= 0 ? normalized.substring(lastSlash + 1) : normalized;
    }

    private String validateDeclaredMimeType(Set<String> allowedMimeTypes, String contentType) {
        String normalizedContentType = normalizeMimeType(contentType);
        if (!StringUtils.hasText(normalizedContentType) || "application/octet-stream".equals(normalizedContentType)) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_MIME_MISSING",
                    "A specific content type is required for presigned uploads."
            );
        }

        if (!allowedMimeTypes.contains(normalizedContentType)) {
            throw new FileUploadException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_MIME_INVALID",
                    "Declared content type is not allowed: " + normalizedContentType
            );
        }
        return normalizedContentType;
    }

    private String sanitizeDomain(String domain) {
        if (!StringUtils.hasText(domain)) {
            return DEFAULT_DOMAIN;
        }

        String sanitizedDomain = domain.trim()
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9/_-]", "-")
                .replaceAll("-{2,}", "-")
                .replaceAll("^[-/]+|[-/]+$", "");

        if (!StringUtils.hasText(sanitizedDomain)) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_DOMAIN_INVALID", "File domain is invalid.");
        }

        return sanitizedDomain;
    }

    private String extractDomainFromKey(String key) {
        String normalizedKey = key.replace("\\", "/");
        String withoutPrefix = stripStoragePrefix(normalizedKey);
        String[] segments = withoutPrefix.split("/");
        if (segments.length < 5) {
            return DEFAULT_DOMAIN;
        }

        int domainSegmentCount = segments.length - 5;
        if (domainSegmentCount <= 0) {
            return DEFAULT_DOMAIN;
        }

        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < domainSegmentCount; i++) {
            if (builder.length() > 0) {
                builder.append('/');
            }
            builder.append(segments[i]);
        }
        return builder.toString();
    }

    private String normalizePrefix(String prefix) {
        if (!StringUtils.hasText(prefix)) {
            return "";
        }
        return prefix.replace("\\", "/").replaceAll("^/+|/+$", "");
    }

    private String normalizeMimeType(String mimeType) {
        if (!StringUtils.hasText(mimeType)) {
            return null;
        }
        return mimeType.split(";")[0].trim().toLowerCase(Locale.ROOT);
    }

    private String stripStoragePrefix(String key) {
        String tmpPrefix = normalizePrefix(fileUploadProperties.getS3().getTmpKeyPrefix());
        if (StringUtils.hasText(tmpPrefix) && key.startsWith(tmpPrefix + "/")) {
            return key.substring(tmpPrefix.length() + 1);
        }

        String finalPrefix = normalizePrefix(fileUploadProperties.getS3().getFinalKeyPrefix());
        if (StringUtils.hasText(finalPrefix) && key.startsWith(finalPrefix + "/")) {
            return key.substring(finalPrefix.length() + 1);
        }

        return key;
    }
}
