package com.haribo.bandibe.auth.service;

import com.haribo.bandibe.ai.config.AiClientProperties;
import com.haribo.bandibe.attendance.domain.FaceCapture;
import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import com.haribo.bandibe.attendance.repository.FaceCaptureRepository;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.MultipartBodyBuilder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
public class FaceLoginService {

    private static final long MAX_FACE_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final int MAX_CANDIDATES = 20;

    private final FaceCaptureRepository faceCaptureRepository;
    private final UserRepository userRepository;
    private final S3PresignedFileService s3PresignedFileService;
    private final RestClient.Builder restClientBuilder;
    private final AiClientProperties aiClientProperties;

    public User login(MultipartFile image) {
        byte[] liveImage = readImage(image);
        Map<Long, FaceCapture> latestByUser = latestRegisteredFacesByUser();
        if (latestByUser.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Registered face is required.");
        }

        for (FaceCapture capture : latestByUser.values()) {
            String registeredFaceUrl = s3PresignedFileService.createPresignedGetUrl(
                    objectUrl(capture),
                    "registered-face.jpg",
                    false
            );
            if (isSameFace(liveImage, contentType(image), registeredFaceUrl)) {
                return userRepository.findById(capture.getUserId())
                        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found."));
            }
        }

        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Face verification failed.");
    }

    private Map<Long, FaceCapture> latestRegisteredFacesByUser() {
        Map<Long, FaceCapture> byUser = new LinkedHashMap<>();
        for (FaceCapture capture : faceCaptureRepository.findTop100ByPurposeInOrderByCreatedAtDesc(
                EnumSet.of(FaceCapturePurpose.ENROLL, FaceCapturePurpose.RE_ENROLL)
        )) {
            byUser.putIfAbsent(capture.getUserId(), capture);
            if (byUser.size() >= MAX_CANDIDATES) {
                break;
            }
        }
        return byUser;
    }

    private boolean isSameFace(byte[] liveImage, String contentType, String registeredFaceUrl) {
        MultipartBodyBuilder body = new MultipartBodyBuilder();
        body.part("file", new ByteArrayResource(liveImage) {
                    @Override
                    public String getFilename() {
                        return "face-login.jpg";
                    }
                })
                .contentType(MediaType.parseMediaType(contentType));

        try {
            FaceCompareResponse response = restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .post()
                    .uri(uriBuilder -> uriBuilder
                            .path("/classify/instrument")
                            .queryParam("face_url", registeredFaceUrl)
                            .build())
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(body.build())
                    .retrieve()
                    .body(FaceCompareResponse.class);
            return response != null && Boolean.TRUE.equals(response.face());
        } catch (RestClientResponseException exception) {
            return false;
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Face recognition server is unavailable.");
        }
    }

    private byte[] readImage(MultipartFile image) {
        if (image == null || image.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "image field is required.");
        }
        String type = contentType(image);
        if (!type.startsWith("image/")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only image files are supported.");
        }
        try {
            byte[] bytes = image.getBytes();
            if (bytes.length == 0) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "image field is empty.");
            }
            if (bytes.length > MAX_FACE_IMAGE_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Face image is too large.");
            }
            return bytes;
        } catch (ResponseStatusException exception) {
            throw exception;
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to read image.");
        }
    }

    private String contentType(MultipartFile image) {
        String contentType = image.getContentType();
        return StringUtils.hasText(contentType) ? contentType.trim().toLowerCase(Locale.ROOT) : MediaType.IMAGE_JPEG_VALUE;
    }

    private String objectUrl(FaceCapture capture) {
        String bucket = capture.getS3Bucket();
        String key = capture.getS3Key();
        return "https://" + bucket + ".s3.amazonaws.com/" + URLEncoder.encode(key, StandardCharsets.UTF_8).replace("+", "%20").replace("%2F", "/");
    }

    private String normalizeBaseUrl() {
        String baseUrl = aiClientProperties.getBaseUrl();
        if (!StringUtils.hasText(baseUrl)) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI base URL is not configured.");
        }
        return baseUrl.trim().replaceAll("/+$", "");
    }

    private record FaceCompareResponse(Boolean face) {
    }
}
