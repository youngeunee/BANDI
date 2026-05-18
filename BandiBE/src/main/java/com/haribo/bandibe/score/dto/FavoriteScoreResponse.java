package com.haribo.bandibe.score.dto;

import com.haribo.bandibe.score.domain.UserDownloadedScore;
import java.time.LocalDateTime;

public record FavoriteScoreResponse(
        Long id,
        boolean favorite,
        LocalDateTime favoritedAt
) {

    public static FavoriteScoreResponse from(UserDownloadedScore score) {
        return new FavoriteScoreResponse(
                score.getId(),
                score.isFavorite(),
                score.getFavoritedAt()
        );
    }
}
