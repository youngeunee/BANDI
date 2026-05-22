package com.haribo.bandibe.attendance.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.LocalDateTime;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "face_captures")
public class FaceCapture {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private FaceCapturePurpose purpose;

    @Column(name = "session_id", length = 64)
    private String sessionId;

    @Column(name = "s3_bucket", nullable = false, length = 128)
    private String s3Bucket;

    @Column(name = "s3_key", nullable = false, length = 512)
    private String s3Key;

    @Column(name = "content_type", nullable = false, length = 64)
    private String contentType;

    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;

    @Column(name = "capture_width")
    private Integer captureWidth;

    @Column(name = "capture_height")
    private Integer captureHeight;

    @Column(name = "verify_score")
    private Double verifyScore;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    private FaceCapture(
            Long userId,
            FaceCapturePurpose purpose,
            String sessionId,
            String s3Bucket,
            String s3Key,
            String contentType,
            long sizeBytes,
            Integer captureWidth,
            Integer captureHeight,
            Double verifyScore
    ) {
        this.userId = userId;
        this.purpose = purpose;
        this.sessionId = sessionId;
        this.s3Bucket = s3Bucket;
        this.s3Key = s3Key;
        this.contentType = contentType;
        this.sizeBytes = sizeBytes;
        this.captureWidth = captureWidth;
        this.captureHeight = captureHeight;
        this.verifyScore = verifyScore;
    }

    public static FaceCapture of(
            Long userId,
            FaceCapturePurpose purpose,
            String sessionId,
            String s3Bucket,
            String s3Key,
            String contentType,
            long sizeBytes,
            Integer captureWidth,
            Integer captureHeight,
            Double verifyScore
    ) {
        return new FaceCapture(
                userId,
                purpose,
                sessionId,
                s3Bucket,
                s3Key,
                contentType,
                sizeBytes,
                captureWidth,
                captureHeight,
                verifyScore
        );
    }

    @PrePersist
    void prePersist() {
        this.createdAt = LocalDateTime.now();
    }
}
