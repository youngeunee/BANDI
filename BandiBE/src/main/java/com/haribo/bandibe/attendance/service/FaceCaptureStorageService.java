package com.haribo.bandibe.attendance.service;

import com.haribo.bandibe.attendance.domain.FaceCapture;
import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import com.haribo.bandibe.attendance.dto.FaceCaptureResponse;
import com.haribo.bandibe.attendance.exception.FaceCaptureException;
import com.haribo.bandibe.attendance.repository.FaceCaptureRepository;
import com.haribo.bandibe.file.config.FileUploadProperties;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import java.io.IOException;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

@Service
@RequiredArgsConstructor
public class FaceCaptureStorageService {

    private static final DateTimeFormatter DATE_PATH_FORMATTER = DateTimeFormatter.ofPattern("yyyy/MM/dd");
    private static final long MAX_FACE_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final Set<String> ALLOWED_CONTENT_TYPES = Set.of(
            "image/jpeg",
            "image/jpg",
            "image/png",
            "image/webp"
    );
    private static final String FACE_KEY_PREFIX = "bandi/face-captures";

    private final FaceCaptureRepository faceCaptureRepository;
    private final S3Client s3Client;
    private final FileUploadProperties fileUploadProperties;
    private final S3PresignedFileService s3PresignedFileService;

    public FaceCaptureResponse save(
            Long userId,
            FaceCapturePurpose purpose,
            String sessionId,
            MultipartFile image,
            Integer captureWidth,
            Integer captureHeight,
            Double verifyScore,
            FaceCaptureResponse.FaceCaptureExtras extras
    ) {
        byte[] bytes = readImageBytes(image);
        String contentType = resolveContentType(image, bytes);
        String bucket = requireBucket();
        String key = buildObjectKey(userId, purpose, contentType);

        try {
            s3Client.putObject(
                    PutObjectRequest.builder()
                            .bucket(bucket)
                            .key(key)
                            .contentType(contentType)
                            .contentLength((long) bytes.length)
                            .build(),
                    RequestBody.fromBytes(bytes)
            );
        } catch (RuntimeException exception) {
            throw new FaceCaptureException(
                    HttpStatus.BAD_GATEWAY,
                    "FACE_CAPTURE_UPLOAD_FAILED",
                    "얼굴 촬영본을 저장하지 못했습니다."
            );
        }

        FaceCapture capture = faceCaptureRepository.save(FaceCapture.of(
                userId,
                purpose,
                normalizeSessionId(sessionId),
                bucket,
                key,
                contentType,
                bytes.length,
                captureWidth,
                captureHeight,
                verifyScore
        ));

        String imageUrl = s3PresignedFileService.createPresignedGetUrl(buildObjectUrl(bucket, key), "face-capture.jpg", false);
        return FaceCaptureResponse.from(capture, imageUrl, extras);
    }

    private byte[] readImageBytes(MultipartFile image) {
        if (image == null || image.isEmpty()) {
            throw new FaceCaptureException(HttpStatus.BAD_REQUEST, "FACE_IMAGE_REQUIRED", "image 필드가 필요합니다.");
        }
        try {
            byte[] bytes = image.getBytes();
            if (bytes.length == 0) {
                throw new FaceCaptureException(HttpStatus.BAD_REQUEST, "FACE_IMAGE_EMPTY", "image 필드가 비어 있습니다.");
            }
            if (bytes.length > MAX_FACE_IMAGE_BYTES) {
                throw new FaceCaptureException(
                        HttpStatus.PAYLOAD_TOO_LARGE,
                        "FACE_IMAGE_TOO_LARGE",
                        "얼굴 촬영본이 허용 크기(5MB)를 초과했습니다."
                );
            }
            return bytes;
        } catch (IOException exception) {
            throw new FaceCaptureException(HttpStatus.BAD_REQUEST, "FACE_IMAGE_READ_FAILED", "image를 읽지 못했습니다.");
        }
    }

    private String resolveContentType(MultipartFile image, byte[] bytes) {
        String raw = image.getContentType();
        if (StringUtils.hasText(raw)) {
            String normalized = raw.trim().toLowerCase(Locale.ROOT);
            if (ALLOWED_CONTENT_TYPES.contains(normalized)) {
                return normalized.equals("image/jpg") ? "image/jpeg" : normalized;
            }
        }
        if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8) {
            return "image/jpeg";
        }
        if (bytes.length >= 8
                && bytes[0] == (byte) 0x89
                && bytes[1] == 0x50
                && bytes[2] == 0x4E
                && bytes[3] == 0x47) {
            return "image/png";
        }
        throw new FaceCaptureException(
                HttpStatus.BAD_REQUEST,
                "FACE_IMAGE_TYPE_UNSUPPORTED",
                "지원하지 않는 이미지 형식입니다. JPEG·PNG·WebP만 가능합니다."
        );
    }

    private String buildObjectKey(Long userId, FaceCapturePurpose purpose, String contentType) {
        String extension = contentType.contains("png") ? "png" : contentType.contains("webp") ? "webp" : "jpg";
        String datePath = LocalDate.now().format(DATE_PATH_FORMATTER);
        return String.join(
                "/",
                FACE_KEY_PREFIX,
                String.valueOf(userId),
                purpose.name().toLowerCase(Locale.ROOT),
                datePath,
                UUID.randomUUID() + "." + extension
        );
    }

    private String normalizeSessionId(String sessionId) {
        if (!StringUtils.hasText(sessionId)) {
            return null;
        }
        String trimmed = sessionId.trim();
        return trimmed.length() > 64 ? trimmed.substring(0, 64) : trimmed;
    }

    private String requireBucket() {
        String bucket = fileUploadProperties.getS3().getBucket();
        if (!StringUtils.hasText(bucket)) {
            throw new FaceCaptureException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "S3_BUCKET_NOT_CONFIGURED",
                    "S3 bucket이 설정되어 있지 않습니다."
            );
        }
        return bucket;
    }

    private String buildObjectUrl(String bucket, String key) {
        String region = fileUploadProperties.getS3().getRegion();
        if (StringUtils.hasText(region)) {
            return "https://" + bucket + ".s3." + region + ".amazonaws.com/" + key;
        }
        return "https://" + bucket + ".s3.amazonaws.com/" + key;
    }
}
