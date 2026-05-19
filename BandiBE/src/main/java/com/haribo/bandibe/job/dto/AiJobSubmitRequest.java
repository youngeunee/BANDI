package com.haribo.bandibe.job.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * BandiAI 악보 생성 파이프라인 POST /jobs 요청 본문.
 * url 또는 sourceUrl 중 하나는 필수이며, 여기서는 Worker MP3 URL을 url 로 전달한다.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AiJobSubmitRequest(
        String jobId,
        String url,
        String bucket,
        String key,
        String title
) {
}
