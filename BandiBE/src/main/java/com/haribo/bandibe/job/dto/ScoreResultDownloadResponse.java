package com.haribo.bandibe.job.dto;

public record ScoreResultDownloadResponse(
        Long resultId,
        String partType,
        String displayName,
        String fileName,
        String downloadUrl
) {
}
