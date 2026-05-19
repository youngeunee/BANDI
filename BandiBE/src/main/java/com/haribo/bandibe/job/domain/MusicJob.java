package com.haribo.bandibe.job.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Lob;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.LocalDateTime;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "music_jobs")
public class MusicJob {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 2048)
    private String url;

    @Column(length = 512)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    private JobStatus status;

    @Column(length = 2048)
    private String s3Url;

    @Column(length = 2048)
    private String thumbnailUrl;

    private Long duration;

    @Lob
    private String errorMessage;

    /** AI 악보 결과 outputs JSON (track key → S3 URL) */
    @Lob
    private String outputsJson;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(nullable = false)
    private LocalDateTime updatedAt;

    private MusicJob(String url) {
        this.url = url;
        this.status = JobStatus.PENDING;
    }

    public static MusicJob pending(String url) {
        return new MusicJob(url);
    }

    public static MusicJob pending(String url, String title) {
        MusicJob job = new MusicJob(url);
        if (title != null && !title.isBlank()) {
            job.title = title.trim();
        }
        return job;
    }

    public void updateStatus(
            JobStatus status,
            String s3Url,
            String thumbnailUrl,
            Long duration,
            String errorMessage,
            String title
    ) {
        this.status = status;
        this.s3Url = s3Url;
        this.thumbnailUrl = thumbnailUrl;
        this.duration = duration;
        this.errorMessage = errorMessage;
        if (title != null && !title.isBlank()) {
            this.title = title.trim();
        }
    }

    public void updateOutputs(String outputsJson) {
        if (outputsJson != null && !outputsJson.isBlank()) {
            this.outputsJson = outputsJson;
        }
    }

    @PrePersist
    void prePersist() {
        LocalDateTime now = LocalDateTime.now();
        this.createdAt = now;
        this.updatedAt = now;
    }

    @PreUpdate
    void preUpdate() {
        this.updatedAt = LocalDateTime.now();
    }
}
