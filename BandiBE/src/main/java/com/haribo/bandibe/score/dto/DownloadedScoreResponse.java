package com.haribo.bandibe.score.dto;

import com.haribo.bandibe.score.domain.UserDownloadedScore;
import java.time.LocalDateTime;

public record DownloadedScoreResponse(
        Long id,
        Long jobId,
        String jobTitle,
        Long scoreResultId,
        String partType,
        String displayName,
        String outputKey,
        String fileName,
        String sourceUrl,
        String downloadUrl,
        String pdfViewUrl,
        String thumbnailUrl,
        boolean favorite,
        LocalDateTime favoritedAt,
        LocalDateTime downloadedAt
) {

    public static DownloadedScoreResponse from(UserDownloadedScore score) {
        return new DownloadedScoreResponse(
                score.getId(),
                score.getMusicJob().getId(),
                score.getMusicJob().getTitle(),
                score.getScoreResult() == null ? null : score.getScoreResult().getId(),
                score.getPartType() != null ? score.getPartType()
                        : (score.getScoreResult() == null ? null : score.getScoreResult().getPartType()),
                score.getDisplayName() != null ? score.getDisplayName()
                        : (score.getScoreResult() == null ? null : score.getScoreResult().getDisplayName()),
                score.getOutputKey() != null ? score.getOutputKey()
                        : (score.getScoreResult() == null ? null : score.getScoreResult().getOutputKey()),
                score.getFileName(),
                score.getSourceUrl(),
                "/api/v1/me/scores/" + score.getId() + "/download",
                "/api/v1/me/scores/" + score.getId() + "/pdf",
                score.getThumbnailUrl() == null ? null : "/api/v1/me/scores/" + score.getId() + "/thumbnail",
                score.isFavorite(),
                score.getFavoritedAt(),
                score.getDownloadedAt()
        );
    }
}
