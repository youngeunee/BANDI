package com.haribo.bandibe.file.service;

import com.haribo.bandibe.file.config.FileUploadProperties;
import com.haribo.bandibe.file.domain.ValidatedFileRequest;
import com.haribo.bandibe.file.domain.ValidatedStoredObject;
import com.haribo.bandibe.file.dto.FileFinalizeRequest;
import com.haribo.bandibe.file.dto.FilePresignRequest;
import com.haribo.bandibe.file.dto.FilePresignResponse;
import com.haribo.bandibe.file.dto.FileUploadResponse;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.exception.FileUploadException;
import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.CopyObjectRequest;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;

@Service
public class S3PresignedFileService {

    private static final Logger log = LoggerFactory.getLogger(S3PresignedFileService.class);
    private static final DateTimeFormatter DATE_PATH_FORMATTER = DateTimeFormatter.ofPattern("yyyy/MM/dd");

    private final S3Presigner s3Presigner;
    private final S3Client s3Client;
    private final FileUploadProperties fileUploadProperties;
    private final FileValidationService fileValidationService;

    public S3PresignedFileService(
            S3Presigner s3Presigner,
            S3Client s3Client,
            FileUploadProperties fileUploadProperties,
            FileValidationService fileValidationService
    ) {
        this.s3Presigner = s3Presigner;
        this.s3Client = s3Client;
        this.fileUploadProperties = fileUploadProperties;
        this.fileValidationService = fileValidationService;
    }

    public FilePresignResponse createPresignUrl(FilePresignRequest request) {
        ValidatedFileRequest validatedFileRequest = fileValidationService.validatePresignRequest(request);
        String bucket = requireBucket();
        String key = buildTempObjectKey(validatedFileRequest);
        Map<String, String> metadata = fileValidationService.buildSignedMetadata(validatedFileRequest);

        PutObjectRequest putObjectRequest = PutObjectRequest.builder()
                .bucket(bucket)
                .key(key)
                .contentType(validatedFileRequest.contentType())
                .metadata(metadata)
                .build();

        PutObjectPresignRequest presignRequest = PutObjectPresignRequest.builder()
                .signatureDuration(fileUploadProperties.getS3().getPresignDuration())
                .putObjectRequest(putObjectRequest)
                .build();

        PresignedPutObjectRequest presignedRequest = s3Presigner.presignPutObject(presignRequest);

        return new FilePresignResponse(
                presignedRequest.url().toString(),
                key,
                "PUT",
                validatedFileRequest.contentType(),
                fileUploadProperties.getS3().getPresignDuration().toSeconds(),
                buildRequiredHeaders(validatedFileRequest.contentType(), metadata)
        );
    }

    public FileUploadResponse completeUpload(FileFinalizeRequest request) {
        if (request == null || !StringUtils.hasText(request.key())) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_KEY_MISSING", "Upload key is required.");
        }

        String bucket = requireBucket();
        String tempKey = normalizeKey(request.key());
        validateTempKey(tempKey);

        HeadObjectResponse headObjectResponse;
        try {
            headObjectResponse = s3Client.headObject(HeadObjectRequest.builder()
                    .bucket(bucket)
                    .key(tempKey)
                    .build());
        } catch (NoSuchKeyException exception) {
            throw new FileUploadException(HttpStatus.NOT_FOUND, "FILE_NOT_FOUND", "Uploaded object was not found.");
        }

        ValidatedStoredObject validatedStoredObject = fileValidationService.validateUploadedObject(tempKey, headObjectResponse);
        String finalKey = buildFinalObjectKey(tempKey);

        try {
            s3Client.copyObject(CopyObjectRequest.builder()
                    .sourceBucket(bucket)
                    .sourceKey(tempKey)
                    .destinationBucket(bucket)
                    .destinationKey(finalKey)
                    .build());
        } catch (RuntimeException exception) {
            deleteSilently(bucket, tempKey, "temp object cleanup after copy failure");
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "S3_FINALIZE_FAILED", "Failed to finalize uploaded object.");
        }

        try {
            s3Client.deleteObject(DeleteObjectRequest.builder()
                    .bucket(bucket)
                    .key(tempKey)
                    .build());
        } catch (RuntimeException exception) {
            log.warn("Failed to delete temp object after successful copy. bucket={} key={}", bucket, tempKey, exception);
        }

        return new FileUploadResponse(
                validatedStoredObject.originalFileName(),
                validatedStoredObject.storedFileName(),
                validatedStoredObject.domain(),
                validatedStoredObject.contentType(),
                validatedStoredObject.size(),
                validatedStoredObject.fileType().folderName(),
                bucket,
                finalKey,
                buildObjectUrl(bucket, finalKey)
        );
    }

    /**
     * Bandi S3 객체면 presigned URL을 만들고, 이미 서명된 URL·외부 HTTPS 링크면 그대로 반환합니다.
     */
    public String resolveGetUrl(String objectUrl, String fileName, boolean attachment) {
        if (!StringUtils.hasText(objectUrl)) {
            throw new FileUploadException(HttpStatus.NOT_FOUND, "S3_OBJECT_URL_MISSING", "S3 object URL is missing.");
        }
        try {
            return createPresignedGetUrl(objectUrl, fileName, attachment);
        } catch (FileUploadException exception) {
            String trimmed = objectUrl.trim();
            if (trimmed.regionMatches(true, 0, "https://", 0, 8) || trimmed.regionMatches(true, 0, "http://", 0, 7)) {
                return trimmed;
            }
            throw exception;
        }
    }

    public String createPresignedGetUrl(String objectUrl, String fileName, boolean attachment) {
        S3ObjectReference objectReference = parseObjectUrl(objectUrl);
        GetObjectRequest.Builder getObjectRequest = GetObjectRequest.builder()
                .bucket(objectReference.bucket())
                .key(objectReference.key());

        if (StringUtils.hasText(fileName)) {
            String dispositionType = attachment ? "attachment" : "inline";
            getObjectRequest.responseContentDisposition(dispositionType + "; filename=\"" + fileName.replace("\"", "") + "\"");
        }

        GetObjectPresignRequest presignRequest = GetObjectPresignRequest.builder()
                .signatureDuration(fileUploadProperties.getS3().getPresignDuration())
                .getObjectRequest(getObjectRequest.build())
                .build();

        return s3Presigner.presignGetObject(presignRequest).url().toString();
    }

    public S3ObjectContent fetchObject(String objectUrl) {
        S3ObjectReference objectReference = parseObjectUrl(objectUrl);
        try (ResponseInputStream<GetObjectResponse> response = s3Client.getObject(GetObjectRequest.builder()
                .bucket(objectReference.bucket())
                .key(objectReference.key())
                .build())) {
            byte[] bytes = response.readAllBytes();
            String contentType = response.response().contentType();
            if (!StringUtils.hasText(contentType)) {
                contentType = "application/octet-stream";
            }
            return new S3ObjectContent(bytes, contentType);
        } catch (NoSuchKeyException exception) {
            throw new FileUploadException(HttpStatus.NOT_FOUND, "S3_OBJECT_NOT_FOUND", "S3 object was not found.");
        } catch (IOException exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "S3_OBJECT_READ_FAILED", "Failed to read S3 object.");
        }
    }

    public String uploadClasspathResource(String resourcePath, String key, String contentType) {
        Resource resource = new ClassPathResource(resourcePath);
        if (!resource.exists()) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "RESOURCE_NOT_FOUND", "Classpath resource was not found.");
        }

        String bucket = requireBucket();
        String normalizedKey = normalizeKey(key);

        try {
            s3Client.putObject(
                    PutObjectRequest.builder()
                            .bucket(bucket)
                            .key(normalizedKey)
                            .contentType(contentType)
                            .build(),
                    RequestBody.fromInputStream(resource.getInputStream(), resource.contentLength())
            );
        } catch (Exception exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "S3_RESOURCE_UPLOAD_FAILED", "Failed to upload classpath resource to S3.");
        }

        return buildObjectUrl(bucket, normalizedKey);
    }

    private void deleteSilently(String bucket, String key, String context) {
        try {
            s3Client.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(key).build());
        } catch (RuntimeException exception) {
            log.warn("Failed to delete S3 object during {}. bucket={} key={}", context, bucket, key, exception);
        }
    }

    private Map<String, String> buildRequiredHeaders(String contentType, Map<String, String> metadata) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Content-Type", contentType);
        metadata.forEach((key, value) -> headers.put("x-amz-meta-" + key, value));
        return headers;
    }

    private String buildTempObjectKey(ValidatedFileRequest validatedFileRequest) {
        String prefix = normalizePrefix(fileUploadProperties.getS3().getTmpKeyPrefix());
        String datePath = LocalDate.now().format(DATE_PATH_FORMATTER);
        String objectName = UUID.randomUUID() + "-" + validatedFileRequest.sanitizedFileName();
        return joinKey(prefix, validatedFileRequest.domain(), validatedFileRequest.fileType().folderName(), datePath, objectName);
    }

    private String buildFinalObjectKey(String tempKey) {
        String normalizedTempPrefix = normalizePrefix(fileUploadProperties.getS3().getTmpKeyPrefix());
        String normalizedFinalPrefix = normalizePrefix(fileUploadProperties.getS3().getFinalKeyPrefix());
        String normalizedKey = normalizeKey(tempKey);

        String expectedPrefix = normalizedTempPrefix + "/";
        if (!normalizedKey.startsWith(expectedPrefix)) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_KEY_INVALID", "Only temporary upload keys can be finalized.");
        }

        String suffix = normalizedKey.substring(expectedPrefix.length());
        return joinKey(normalizedFinalPrefix, suffix);
    }

    private void validateTempKey(String key) {
        String normalizedTempPrefix = normalizePrefix(fileUploadProperties.getS3().getTmpKeyPrefix());
        if (!key.startsWith(normalizedTempPrefix + "/")) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_KEY_INVALID", "The key is not inside the temporary upload prefix.");
        }
    }

    private String buildObjectUrl(String bucket, String key) {
        return "https://" + bucket + ".s3." + fileUploadProperties.getS3().getRegion() + ".amazonaws.com/" + key;
    }

    private S3ObjectReference parseObjectUrl(String objectUrl) {
        if (!StringUtils.hasText(objectUrl)) {
            throw new FileUploadException(HttpStatus.NOT_FOUND, "S3_OBJECT_URL_MISSING", "S3 object URL is missing.");
        }

        String bucket = requireBucket();
        String normalized = objectUrl.trim();
        String s3Prefix = "s3://" + bucket + "/";
        if (normalized.startsWith(s3Prefix)) {
            return new S3ObjectReference(bucket, normalizeKey(normalized.substring(s3Prefix.length())));
        }

        try {
            java.net.URI uri = java.net.URI.create(normalized);
            String host = uri.getHost();
            String path = uri.getPath() == null ? "" : uri.getPath().replaceAll("^/+", "");
            String virtualHostedPrefix = bucket + ".s3.";
            if (host != null && (host.startsWith(virtualHostedPrefix) || host.equals(bucket + ".s3.amazonaws.com"))) {
                return new S3ObjectReference(bucket, normalizeKey(path));
            }

            if (host != null && host.startsWith("s3.") && path.startsWith(bucket + "/")) {
                return new S3ObjectReference(bucket, normalizeKey(path.substring(bucket.length() + 1)));
            }
        } catch (IllegalArgumentException exception) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "S3_OBJECT_URL_INVALID", "S3 object URL is invalid.");
        }

        throw new FileUploadException(HttpStatus.BAD_REQUEST, "S3_OBJECT_URL_UNSUPPORTED", "Only configured bucket S3 URLs can be signed.");
    }

    private String normalizeKey(String key) {
        return key.replace("\\", "/").replaceAll("^/+|/+$", "");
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

    private String requireBucket() {
        String bucket = fileUploadProperties.getS3().getBucket();
        if (!StringUtils.hasText(bucket)) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "S3_BUCKET_NOT_CONFIGURED", "S3 bucket is not configured.");
        }
        return bucket;
    }

    private record S3ObjectReference(String bucket, String key) {
    }
}
