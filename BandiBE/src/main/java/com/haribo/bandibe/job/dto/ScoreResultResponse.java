package com.haribo.bandibe.job.dto;

import com.haribo.bandibe.job.domain.ScoreResult;

public record ScoreResultResponse(
        Long id,
        String partType,
        String displayName,
        String fileName,
        String downloadUrl,
        String thumbnailUrl
) {

    public static ScoreResultResponse from(ScoreResult result) {
        Long jobId = result.getMusicJob().getId();
        return new ScoreResultResponse(
                result.getId(),
                result.getPartType(),
                result.getDisplayName(),
                result.getFileName(),
                "/api/v1/jobs/" + jobId + "/results/" + result.getId() + "/result-url",
                result.getThumbnailUrl() == null ? null : "/api/v1/jobs/" + jobId + "/results/" + result.getId() + "/thumbnail"
        );
    }
}
