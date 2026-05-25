package com.haribo.bandibe.attendance.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.haribo.bandibe.attendance.domain.FaceCapture;
import com.haribo.bandibe.attendance.domain.FaceEmbedding;
import com.haribo.bandibe.attendance.repository.FaceCaptureRepository;
import com.haribo.bandibe.attendance.repository.FaceEmbeddingRepository;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
public class FaceEmbeddingService {

    private static final long MAX_FACE_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final TypeReference<List<Double>> DOUBLE_LIST = new TypeReference<>() {
    };

    private final FaceEmbeddingClient faceEmbeddingClient;
    private final FaceEmbeddingRepository faceEmbeddingRepository;
    private final FaceCaptureRepository faceCaptureRepository;
    private final UserRepository userRepository;
    private final ObjectMapper objectMapper;

    @Value("${app.face.login-threshold:0.4}")
    private double loginThreshold;

    @Transactional
    public void saveEnrollmentEmbedding(Long userId, Long captureId, MultipartFile image) {
        byte[] bytes = readImage(image);
        List<Double> embedding = faceEmbeddingClient.extract(bytes, contentType(image));
        FaceCapture capture = faceCaptureRepository.findById(captureId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Face capture not found."));

        for (FaceEmbedding previous : faceEmbeddingRepository.findByUserIdAndActiveTrueOrderByCreatedAtDesc(userId)) {
            previous.deactivate();
        }

        faceEmbeddingRepository.save(FaceEmbedding.of(
                userId,
                capture,
                toJson(embedding),
                embedding.size()
        ));
    }

    @Transactional(readOnly = true)
    public User identify(MultipartFile image) {
        byte[] bytes = readImage(image);
        List<Double> live = faceEmbeddingClient.extract(bytes, contentType(image));
        Map<Long, FaceEmbedding> latestByUser = latestActiveEmbeddingsByUser();
        if (latestByUser.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Registered face is required.");
        }

        Long bestUserId = null;
        double bestScore = -1.0;
        for (FaceEmbedding candidate : latestByUser.values()) {
            List<Double> stored = fromJson(candidate.getEmbeddingJson());
            double score = dot(live, stored);
            if (score > bestScore) {
                bestScore = score;
                bestUserId = candidate.getUserId();
            }
        }

        if (bestUserId == null || bestScore < loginThreshold) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Face verification failed.");
        }

        return userRepository.findById(bestUserId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "User not found."));
    }

    private Map<Long, FaceEmbedding> latestActiveEmbeddingsByUser() {
        Map<Long, FaceEmbedding> byUser = new LinkedHashMap<>();
        for (FaceEmbedding embedding : faceEmbeddingRepository.findTop1000ByActiveTrueOrderByCreatedAtDesc()) {
            byUser.putIfAbsent(embedding.getUserId(), embedding);
        }
        return byUser;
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
        return StringUtils.hasText(contentType) ? contentType.trim().toLowerCase() : "image/jpeg";
    }

    private String toJson(List<Double> embedding) {
        try {
            return objectMapper.writeValueAsString(embedding);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to serialize face embedding.");
        }
    }

    private List<Double> fromJson(String json) {
        try {
            return objectMapper.readValue(json, DOUBLE_LIST);
        } catch (Exception exception) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Stored face embedding is invalid.");
        }
    }

    private double dot(List<Double> a, List<Double> b) {
        int n = Math.min(a.size(), b.size());
        double sum = 0.0;
        for (int i = 0; i < n; i++) {
            sum += a.get(i) * b.get(i);
        }
        return sum;
    }
}
