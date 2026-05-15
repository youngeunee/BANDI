package com.haribo.bandibe.score.domain;

import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.job.domain.MusicJob;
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
        name = "user_downloaded_scores",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_user_downloaded_scores_user_job", columnNames = {"user_id", "music_job_id"})
        }
)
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

    @Column(nullable = false, length = 255)
    private String fileName;

    @Column(nullable = false, length = 2048)
    private String sourceUrl;

    @Column(length = 2048)
    private String resultUrl;

    @Column(length = 2048)
    private String thumbnailUrl;

    @Column(nullable = false)
    private boolean favorite = false;

    private LocalDateTime favoritedAt;

    @Column(nullable = false, updatable = false)
    private LocalDateTime downloadedAt;

    private UserDownloadedScore(User user, MusicJob musicJob, String fileName, String sourceUrl, String resultUrl, String thumbnailUrl) {
        this.user = user;
        this.musicJob = musicJob;
        this.fileName = fileName;
        this.sourceUrl = sourceUrl;
        this.resultUrl = resultUrl;
        this.thumbnailUrl = thumbnailUrl;
    }

    public static UserDownloadedScore create(User user, MusicJob musicJob, String fileName) {
        return new UserDownloadedScore(user, musicJob, fileName, musicJob.getUrl(), musicJob.getS3Url(), musicJob.getThumbnailUrl());
    }

    public static UserDownloadedScore create(User user, MusicJob musicJob, String fileName, String resultUrl, String thumbnailUrl) {
        return new UserDownloadedScore(user, musicJob, fileName, musicJob.getUrl(), resultUrl, thumbnailUrl);
    }

    public void updateTarget(String fileName, String resultUrl, String thumbnailUrl) {
        this.fileName = fileName;
        this.resultUrl = resultUrl;
        this.thumbnailUrl = thumbnailUrl;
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
