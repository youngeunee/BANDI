package com.haribo.bandibe.score.domain;

import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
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
import java.time.LocalDateTime;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "user_downloaded_scores")
public class UserDownloadedScore {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "music_job_id", nullable = false)
    private MusicJob musicJob;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "score_result_id")
    private ScoreResult scoreResult;

    @Column(nullable = false, length = 255)
    private String fileName;

    @Column(nullable = false, length = 2048)
    private String sourceUrl;

    @Column(length = 2048)
    private String resultUrl;

    @Column(length = 2048)
    private String thumbnailUrl;

    @Column(length = 50)
    private String partType;

    @Column(length = 255)
    private String displayName;

    /** AI outputs 키 (예: bass_pdf) */
    @Column(length = 64)
    private String outputKey;

    @Column(nullable = false)
    private boolean favorite = false;

    private LocalDateTime favoritedAt;

    @Column(nullable = false, updatable = false)
    private LocalDateTime downloadedAt;

    private UserDownloadedScore(
            User user,
            MusicJob musicJob,
            String fileName,
            String sourceUrl,
            String resultUrl,
            String thumbnailUrl,
            String partType,
            String displayName,
            String outputKey
    ) {
        this.user = user;
        this.musicJob = musicJob;
        this.fileName = fileName;
        this.sourceUrl = sourceUrl;
        this.resultUrl = resultUrl;
        this.thumbnailUrl = thumbnailUrl;
        this.partType = partType;
        this.displayName = displayName;
        this.outputKey = outputKey;
    }

    public static UserDownloadedScore create(User user, MusicJob musicJob, String fileName) {
        return new UserDownloadedScore(
                user,
                musicJob,
                fileName,
                musicJob.getUrl(),
                musicJob.getS3Url(),
                musicJob.getThumbnailUrl(),
                null,
                null,
                null
        );
    }

    public static UserDownloadedScore create(User user, MusicJob musicJob, String fileName, String resultUrl, String thumbnailUrl) {
        return new UserDownloadedScore(user, musicJob, fileName, musicJob.getUrl(), resultUrl, thumbnailUrl, null, null, null);
    }

    public static UserDownloadedScore createPart(
            User user,
            MusicJob musicJob,
            String fileName,
            String resultUrl,
            String thumbnailUrl,
            String partType,
            String displayName,
            String outputKey
    ) {
        return new UserDownloadedScore(
                user,
                musicJob,
                fileName,
                musicJob.getUrl(),
                resultUrl,
                thumbnailUrl,
                partType,
                displayName,
                outputKey
        );
    }

    public static UserDownloadedScore create(User user, ScoreResult scoreResult) {
        UserDownloadedScore score = new UserDownloadedScore(
                user,
                scoreResult.getMusicJob(),
                scoreResult.getFileName(),
                scoreResult.getMusicJob().getUrl(),
                scoreResult.getS3Url(),
                scoreResult.getThumbnailUrl(),
                scoreResult.getPartType(),
                scoreResult.getDisplayName(),
                scoreResult.getOutputKey()
        );
        score.scoreResult = scoreResult;
        return score;
    }

    public void updateTarget(String fileName, String resultUrl, String thumbnailUrl) {
        updateTarget(fileName, resultUrl, thumbnailUrl, this.partType, this.displayName, this.outputKey);
    }

    public void updateTarget(
            String fileName,
            String resultUrl,
            String thumbnailUrl,
            String partType,
            String displayName,
            String outputKey
    ) {
        this.fileName = fileName;
        this.resultUrl = resultUrl;
        this.thumbnailUrl = thumbnailUrl;
        this.partType = partType;
        this.displayName = displayName;
        this.outputKey = outputKey;
    }

    public void markFavorite() {
        if (!favorite) {
            this.favorite = true;
            this.favoritedAt = LocalDateTime.now();
        }
    }

    public void unmarkFavorite() {
        this.favorite = false;
        this.favoritedAt = null;
    }

    @PrePersist
    void prePersist() {
        this.downloadedAt = LocalDateTime.now();
    }
}
