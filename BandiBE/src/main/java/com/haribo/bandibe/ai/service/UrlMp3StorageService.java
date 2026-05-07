package com.haribo.bandibe.ai.service;

import com.haribo.bandibe.ai.dto.AiProcessRequest;
import com.haribo.bandibe.ai.exception.AiProcessingException;
import com.haribo.bandibe.file.config.FileUploadProperties;
import java.net.URI;
import java.net.URISyntaxException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

@RequiredArgsConstructor
@Service
public class UrlMp3StorageService {

    private static final DateTimeFormatter DATE_PATH_FORMATTER = DateTimeFormatter.ofPattern("yyyy/MM/dd");
    private static final String MP3_EXTENSION = ".mp3";
    private static final String MP3_CONTENT_TYPE = "audio/mpeg";

    private final RestClient.Builder restClientBuilder;
    private final S3Client s3Client;
    private final FileUploadProperties fileUploadProperties;

    public AiProcessRequest store(String url) {
        URI uri = validateUrl(url);
        byte[] mp3 = download(uri);
        validateSize(mp3);

        String bucket = requireBucket();
        String key = buildObjectKey(uri);

        try {
            s3Client.putObject(PutObjectRequest.builder()
                            .bucket(bucket)
                            .key(key)
                            .contentType(MP3_CONTENT_TYPE)
                            .contentLength((long) mp3.length)
                            .build(),
                    RequestBody.fromBytes(mp3));
        } catch (RuntimeException exception) {
            throw new AiProcessingException(HttpStatus.BAD_GATEWAY, "AI_SOURCE_UPLOAD_FAILED", "Failed to store URL mp3 in S3.");
        }

        return new AiProcessRequest(bucket, key);
    }

    private URI validateUrl(String url) {
        if (!StringUtils.hasText(url)) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_URL_REQUIRED", "url is required.");
        }

        String normalizedUrl = url.trim();
        try {
            URI uri = new URI(normalizedUrl);
            String scheme = uri.getScheme();
            if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) || uri.getHost() == null) {
                throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_URL_INVALID", "url must be a valid HTTP/HTTPS URL.");
            }
            if (!hasMp3Extension(uri.getPath())) {
                throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_NOT_MP3", "Only mp3 inputs are supported.");
            }
            return uri;
        } catch (URISyntaxException exception) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_URL_INVALID", "url must be a valid HTTP/HTTPS URL.");
        }
    }

    private byte[] download(URI uri) {
        try {
            byte[] body = restClientBuilder.clone()
                    .build()
                    .get()
                    .uri(uri)
                    .retrieve()
                    .body(byte[].class);

            if (body == null || body.length == 0) {
                throw new AiProcessingException(HttpStatus.BAD_GATEWAY, "AI_SOURCE_DOWNLOAD_EMPTY", "Downloaded mp3 is empty.");
            }
            return body;
        } catch (RestClientException exception) {
            throw new AiProcessingException(HttpStatus.BAD_GATEWAY, "AI_SOURCE_DOWNLOAD_FAILED", "Failed to download mp3 from URL.");
        }
    }

    private void validateSize(byte[] mp3) {
        long maxSize = fileUploadProperties.getMaxSize().toBytes();
        if (mp3.length > maxSize) {
            throw new AiProcessingException(HttpStatus.PAYLOAD_TOO_LARGE, "AI_SOURCE_SIZE_EXCEEDED", "Downloaded mp3 exceeds the maximum allowed size.");
        }
    }

    private String buildObjectKey(URI uri) {
        String prefix = normalizePrefix(fileUploadProperties.getS3().getFinalKeyPrefix());
        String datePath = LocalDate.now().format(DATE_PATH_FORMATTER);
        String fileName = sanitizeFileName(extractFileName(uri.getPath()));
        return joinKey(prefix, "url", "audio", datePath, UUID.randomUUID() + "-" + fileName);
    }

    private String extractFileName(String path) {
        if (!StringUtils.hasText(path)) {
            return "source.mp3";
        }
        int slashIndex = path.lastIndexOf('/');
        String fileName = slashIndex >= 0 ? path.substring(slashIndex + 1) : path;
        return StringUtils.hasText(fileName) ? fileName : "source.mp3";
    }

    private String sanitizeFileName(String fileName) {
        String sanitized = fileName.trim()
                .replaceAll("[^A-Za-z0-9._-]+", "-")
                .replaceAll("-+", "-")
                .replaceAll("^-+|-+$", "");

        if (!StringUtils.hasText(sanitized)) {
            return "source.mp3";
        }
        return sanitized.toLowerCase(Locale.ROOT).endsWith(MP3_EXTENSION) ? sanitized : sanitized + MP3_EXTENSION;
    }

    private boolean hasMp3Extension(String value) {
        return StringUtils.hasText(value) && value.trim().toLowerCase(Locale.ROOT).endsWith(MP3_EXTENSION);
    }

    private String requireBucket() {
        String bucket = fileUploadProperties.getS3().getBucket();
        if (!StringUtils.hasText(bucket)) {
            throw new AiProcessingException(HttpStatus.SERVICE_UNAVAILABLE, "S3_BUCKET_NOT_CONFIGURED", "S3 bucket is not configured.");
        }
        return bucket;
    }

    private String normalizePrefix(String prefix) {
        if (!StringUtils.hasText(prefix)) {
            return "";
        }
        return prefix.replace("\\", "/").replaceAll("^/+|/+$", "");
    }

    private String joinKey(String... parts) {
        StringBuilder builder = new StringBuilder();
        for (String part : parts) {
            if (!StringUtils.hasText(part)) {
                continue;
            }
            String normalizedPart = part.replace("\\", "/").replaceAll("^/+|/+$", "");
            if (!StringUtils.hasText(normalizedPart)) {
                continue;
            }
            if (builder.length() > 0) {
                builder.append('/');
            }
            builder.append(normalizedPart);
        }
        return builder.toString();
    }
}
