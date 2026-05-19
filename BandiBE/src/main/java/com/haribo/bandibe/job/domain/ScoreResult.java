package com.haribo.bandibe.job.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import java.time.LocalDateTime;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(
        name = "score_results",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_score_results_job_part", columnNames = {"music_job_id", "part_type"})
        }
)
public class ScoreResult {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "music_job_id", nullable = false)
    private MusicJob musicJob;

    @Column(nullable = false, length = 50)
    private String partType;

    @Column(nullable = false, length = 255)
    private String displayName;

    @Column(nullable = false, length = 255)
    private String fileName;

    @Column(nullable = false, length = 2048)
    private String s3Url;

    @Column(length = 2048)
    private String thumbnailUrl;

    /** AI outputs 키 (예: bass_pdf) */
    @Column(length = 64)
    private String outputKey;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    private ScoreResult(
            MusicJob musicJob,
            String partType,
            String displayName,
            String fileName,
            String s3Url,
            String thumbnailUrl,
            String outputKey
    ) {
        this.musicJob = musicJob;
        this.partType = partType;
        this.displayName = displayName;
        this.fileName = fileName;
        this.s3Url = s3Url;
        this.thumbnailUrl = thumbnailUrl;
        this.outputKey = outputKey;
    }

    public static ScoreResult create(
            MusicJob musicJob,
            String partType,
            String displayName,
            String fileName,
            String s3Url,
            String thumbnailUrl,
            String outputKey
    ) {
        return new ScoreResult(musicJob, partType, displayName, fileName, s3Url, thumbnailUrl, outputKey);
    }

    public void updateFrom(String displayName, String fileName, String s3Url, String thumbnailUrl, String outputKey) {
        this.displayName = displayName;
        this.fileName = fileName;
        this.s3Url = s3Url;
        this.thumbnailUrl = thumbnailUrl;
        this.outputKey = outputKey;
    }

    @PrePersist
    void prePersist() {
        this.createdAt = LocalDateTime.now();
    }
}
