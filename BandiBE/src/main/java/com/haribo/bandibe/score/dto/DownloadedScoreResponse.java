package com.haribo.bandibe.score.dto;

import com.haribo.bandibe.score.domain.UserDownloadedScore;
import java.time.LocalDateTime;

public record DownloadedScoreResponse(
        Long id,
        Long jobId,
        Long scoreResultId,
        String partType,
        String displayName,
        String fileName,
        String sourceUrl,
        String downloadUrl,
        String thumbnailUrl,
        boolean favorite,
        LocalDateTime favoritedAt,
        LocalDateTime downloadedAt
) {

    public static DownloadedScoreResponse from(UserDownloadedScore score) {
        return new DownloadedScoreResponse(
                score.getId(),
                score.getMusicJob().getId(),
                score.getScoreResult() == null ? null : score.getScoreResult().getId(),
                score.getScoreResult() == null ? null : score.getScoreResult().getPartType(),
                score.getScoreResult() == null ? null : score.getScoreResult().getDisplayName(),
                score.getFileName(),
                score.getSourceUrl(),
                "/api/v1/me/scores/" + score.getId() + "/download",
                score.getThumbnailUrl() == null ? null : "/api/v1/me/scores/" + score.getId() + "/thumbnail",
                score.isFavorite(),
                score.getFavoritedAt(),
                score.getDownloadedAt()
        );
    }
}
