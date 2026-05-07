package com.haribo.bandibe.file.service;

import com.haribo.bandibe.file.config.FileUploadProperties;
import com.haribo.bandibe.file.dto.FileFinalizeRequest;
import com.haribo.bandibe.file.dto.FilePresignRequest;
import com.haribo.bandibe.file.dto.FilePresignResponse;
import com.haribo.bandibe.file.dto.FileUploadResponse;
import com.haribo.bandibe.file.dto.TestResourceInfoResponse;
import com.haribo.bandibe.file.dto.TestResourceUploadRequest;
import com.haribo.bandibe.file.dto.TestResourceUploadResponse;
import com.haribo.bandibe.file.exception.FileUploadException;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLConnection;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StreamUtils;
import org.springframework.util.StringUtils;

@Profile("dev")
@Service
public class FileTestService {

    private static final String DEFAULT_RESOURCE_PREFIX = "music";

    private final S3PresignedFileService s3PresignedFileService;
    private final FileValidationService fileValidationService;
    private final FileUploadProperties fileUploadProperties;
    private final HttpClient httpClient = HttpClient.newHttpClient();

    public FileTestService(S3PresignedFileService s3PresignedFileService, FileValidationService fileValidationService, FileUploadProperties fileUploadProperties) {
        this.s3PresignedFileService = s3PresignedFileService;
        this.fileValidationService = fileValidationService;
        this.fileUploadProperties = fileUploadProperties;
    }

    public List<TestResourceInfoResponse> listResources() {
        String resourcePrefix = resolveResourcePrefix();
        PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();

        try {
            Resource[] resources = resolver.getResources("classpath*:" + resourcePrefix + "/**/*");
            return Arrays.stream(resources)
                    .filter(Resource::isReadable)
                    .filter(this::isFileResource)
                    .map(resource -> toResourceInfo(resourcePrefix, resource))
                    .sorted(Comparator.comparing(TestResourceInfoResponse::resourcePath))
                    .toList();
        } catch (IOException exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "TEST_RESOURCE_LIST_FAILED", "Failed to read test resources.");
        }
    }

    public TestResourceUploadResponse uploadResource(TestResourceUploadRequest request) {
        if (request == null || !StringUtils.hasText(request.resourcePath())) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "TEST_RESOURCE_PATH_MISSING", "Test resource path is required.");
        }

        String resourcePath = resolveResourcePath(request.resourcePath());
        ClassPathResource resource = new ClassPathResource(resourcePath);
        if (!resource.exists() || !resource.isReadable()) {
            throw new FileUploadException(HttpStatus.NOT_FOUND, "TEST_RESOURCE_NOT_FOUND", "Test resource was not found: " + resourcePath);
        }

        String fileName = resource.getFilename();
        long size = contentLength(resource);
        String contentType = resolveContentType(resource, request.contentType());

        FilePresignResponse presignResponse = s3PresignedFileService.createPresignUrl(new FilePresignRequest(
                fileName,
                contentType,
                size,
                request.domain(),
                null
        ));

        int uploadStatus = uploadToPresignedUrl(resource, presignResponse);
        FileUploadResponse fileUploadResponse = s3PresignedFileService.completeUpload(new FileFinalizeRequest(presignResponse.key()));

        return new TestResourceUploadResponse(resourcePath, presignResponse.key(), uploadStatus, fileUploadResponse);
    }

    private TestResourceInfoResponse toResourceInfo(String resourcePrefix, Resource resource) {
        try {
            String fileName = resource.getFilename();
            String resourcePath = resourcePrefix + "/" + fileName;
            return new TestResourceInfoResponse(
                    resourcePath,
                    fileName,
                    resource.contentLength(),
                    resolveContentType(resource, null)
            );
        } catch (IOException exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "TEST_RESOURCE_READ_FAILED", "Failed to inspect test resource.");
        }
    }

    private int uploadToPresignedUrl(Resource resource, FilePresignResponse presignResponse) {
        try (InputStream inputStream = resource.getInputStream()) {
            byte[] body = StreamUtils.copyToByteArray(inputStream);
            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(presignResponse.uploadUrl()))
                    .PUT(HttpRequest.BodyPublishers.ofByteArray(body));

            presignResponse.headers().forEach(requestBuilder::header);

            HttpResponse<Void> response = httpClient.send(requestBuilder.build(), HttpResponse.BodyHandlers.discarding());
            if (response.statusCode() != 200 && response.statusCode() != 204) {
                throw new FileUploadException(
                        HttpStatus.BAD_GATEWAY,
                        "TEST_RESOURCE_UPLOAD_FAILED",
                        "Uploading the test resource to the presigned URL failed with status " + response.statusCode() + "."
                );
            }
            return response.statusCode();
        } catch (IOException exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "TEST_RESOURCE_READ_FAILED", "Failed to read the test resource.");
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "TEST_RESOURCE_UPLOAD_INTERRUPTED", "Test resource upload was interrupted.");
        }
    }

    private String resolveContentType(Resource resource, String requestedContentType) {
        if (StringUtils.hasText(requestedContentType)) {
            return requestedContentType;
        }

        String fileName = resource.getFilename();
        String guessedContentType = URLConnection.guessContentTypeFromName(fileName);
        if (StringUtils.hasText(guessedContentType)) {
            return guessedContentType;
        }

        String extension = fileValidationService.extractExtension(fileName);
        Set<String> allowedMimeTypes = fileUploadProperties.getAllowedMimeTypes(extension);
        if (allowedMimeTypes.isEmpty()) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "FILE_EXTENSION_INVALID", "Unsupported file extension: " + extension);
        }
        return allowedMimeTypes.iterator().next();
    }

    private String resolveResourcePath(String resourcePath) {
        String normalized = resourcePath.replace("\\", "/").trim().replaceAll("^/+", "");
        if (!StringUtils.hasText(normalized) || normalized.contains("..")) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "TEST_RESOURCE_PATH_INVALID", "Test resource path is invalid.");
        }

        String resourcePrefix = resolveResourcePrefix();
        if (!normalized.contains("/")) {
            normalized = resourcePrefix + "/" + normalized;
        }

        if (!normalized.startsWith(resourcePrefix + "/")) {
            throw new FileUploadException(HttpStatus.BAD_REQUEST, "TEST_RESOURCE_PATH_INVALID", "Test resources must be loaded from " + resourcePrefix + "/.");
        }

        return normalized;
    }

    private boolean isFileResource(Resource resource) {
        try {
            return resource.exists() && resource.contentLength() > 0 && resource.getFilename() != null;
        } catch (IOException exception) {
            return false;
        }
    }

    private long contentLength(Resource resource) {
        try {
            return resource.contentLength();
        } catch (IOException exception) {
            throw new FileUploadException(HttpStatus.INTERNAL_SERVER_ERROR, "TEST_RESOURCE_READ_FAILED", "Failed to determine the test resource size.");
        }
    }

    private String resolveResourcePrefix() {
        return DEFAULT_RESOURCE_PREFIX;
    }
}
