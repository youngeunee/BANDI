package com.haribo.bandibe.job.ai;

import com.haribo.bandibe.ai.config.AiClientProperties;
import com.haribo.bandibe.job.dto.AiJobStatusResponse;
import com.haribo.bandibe.job.dto.AiJobSubmitRequest;
import com.haribo.bandibe.job.exception.JobException;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

@RequiredArgsConstructor
@Component
public class AiJobClient {

    private static final Logger log = LoggerFactory.getLogger(AiJobClient.class);

    private final RestClient.Builder restClientBuilder;
    private final AiClientProperties aiClientProperties;

    public boolean isEnabled() {
        return StringUtils.hasText(aiClientProperties.getBaseUrl());
    }

    /**
     * AI job이 없으면 POST /jobs 로 등록하고 응답(동기 s3Url 포함 가능)을 반환합니다.
     */
    public AiJobStatusResponse ensureSubmitted(Long jobId, String mp3Url) {
        if (!isEnabled()) {
            return null;
        }
        AiJobStatusResponse existing = getStatus(jobId);
        if (existing != null) {
            return existing;
        }
        return submit(jobId, mp3Url);
    }

    /**
     * 악보 생성 파이프라인에 job 등록.
     * RunPod 등은 POST 응답 본문에 {@code s3Url}·{@code status}를 바로 내려줄 수 있습니다.
     */
    public AiJobStatusResponse submit(Long jobId, String mp3Url) {
        AiJobSubmitRequest payload = buildSubmitRequest(jobId, mp3Url);

        try {
            return restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .post()
                    .uri(normalizeJobsPath())
                    .headers(this::applyAuthHeader)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .body(AiJobStatusResponse.class);
        } catch (RestClientResponseException exception) {
            log.warn(
                    "AI job request failed. baseUrl={} path={} jobId={} status={} body={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getStatusCode(),
                    exception.getResponseBodyAsString()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "AI_JOB_REQUEST_FAILED", "AI job request failed: " + exception.getStatusCode());
        } catch (RestClientException exception) {
            log.warn(
                    "AI job request failed. baseUrl={} path={} jobId={} message={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getMessage()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "AI_JOB_REQUEST_FAILED", "AI job request failed.");
        }
    }

    public AiJobStatusResponse getStatus(Long jobId) {
        try {
            return restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .get()
                    .uri(normalizeJobsPath() + "/" + jobId)
                    .headers(this::applyAuthHeader)
                    .retrieve()
                    .body(AiJobStatusResponse.class);
        } catch (RestClientResponseException exception) {
            if (exception.getStatusCode() == HttpStatus.NOT_FOUND) {
                return null;
            }
            log.warn(
                    "AI job status request failed. baseUrl={} path={} jobId={} status={} body={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getStatusCode(),
                    exception.getResponseBodyAsString()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "AI_JOB_STATUS_REQUEST_FAILED", "AI job status request failed: " + exception.getStatusCode());
        } catch (RestClientException exception) {
            log.warn(
                    "AI job status request failed. baseUrl={} path={} jobId={} message={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getMessage()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "AI_JOB_STATUS_REQUEST_FAILED", "AI job status request failed.");
        }
    }

    private AiJobSubmitRequest buildSubmitRequest(Long jobId, String mp3Url) {
        String bucket = normalizeNullable(aiClientProperties.getResultBucket());
        String keyPrefix = resolveResultKeyPrefix(jobId);
        return new AiJobSubmitRequest(
                String.valueOf(jobId),
                mp3Url,
                bucket,
                keyPrefix
        );
    }

    private String resolveResultKeyPrefix(Long jobId) {
        String template = aiClientProperties.getResultKeyPrefix();
        if (!StringUtils.hasText(template)) {
            return "bandi/" + jobId;
        }
        return template.trim().replace("{jobId}", String.valueOf(jobId));
    }

    private void applyAuthHeader(org.springframework.http.HttpHeaders headers) {
        if (StringUtils.hasText(aiClientProperties.getApiKey())) {
            headers.setBearerAuth(aiClientProperties.getApiKey().trim());
        }
    }

    private String normalizeBaseUrl() {
        String baseUrl = aiClientProperties.getBaseUrl();
        if (!StringUtils.hasText(baseUrl)) {
            throw new JobException(HttpStatus.SERVICE_UNAVAILABLE, "AI_NOT_CONFIGURED", "AI base URL is not configured.");
        }
        return baseUrl.trim();
    }

    private String normalizeJobsPath() {
        String jobsPath = aiClientProperties.getJobsPath();
        if (!StringUtils.hasText(jobsPath)) {
            return "/jobs";
        }
        String trimmedPath = jobsPath.trim();
        return trimmedPath.startsWith("/") ? trimmedPath : "/" + trimmedPath;
    }

    private String normalizeNullable(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }
}
