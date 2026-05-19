package com.haribo.bandibe.job.worker;

import com.haribo.bandibe.job.config.WorkerClientProperties;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import java.util.LinkedHashMap;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@RequiredArgsConstructor
@Component
public class WorkerJobClient {

    private static final Logger log = LoggerFactory.getLogger(WorkerJobClient.class);

    private final RestClient.Builder restClientBuilder;
    private final WorkerClientProperties workerClientProperties;

    public void submit(Long jobId, String url, String title) {
        Map<String, String> payload = new LinkedHashMap<>();
        payload.put("jobId", String.valueOf(jobId));
        payload.put("url", url);
        if (StringUtils.hasText(title)) {
            payload.put("title", title.trim());
        }

        try {
            restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .post()
                    .uri(normalizeJobsPath())
                    .headers(this::applyAuthHeader)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientResponseException exception) {
            log.warn(
                    "Worker job request failed. baseUrl={} path={} status={} body={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    exception.getStatusCode(),
                    exception.getResponseBodyAsString()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "WORKER_REQUEST_FAILED", "Worker job request failed: " + exception.getStatusCode());
        } catch (RestClientException exception) {
            log.warn(
                    "Worker job request failed. baseUrl={} path={} message={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    exception.getMessage()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "WORKER_REQUEST_FAILED", "Worker job request failed.");
        }
    }

    public WorkerJobStatusResponse getStatus(Long jobId) {
        try {
            return restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .get()
                    .uri(normalizeJobsPath() + "/" + jobId)
                    .headers(this::applyAuthHeader)
                    .retrieve()
                    .body(WorkerJobStatusResponse.class);
        } catch (RestClientResponseException exception) {
            log.warn(
                    "Worker job status request failed. baseUrl={} path={} jobId={} status={} body={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getStatusCode(),
                    exception.getResponseBodyAsString()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "WORKER_STATUS_REQUEST_FAILED", "Worker job status request failed: " + exception.getStatusCode());
        } catch (RestClientException exception) {
            log.warn(
                    "Worker job status request failed. baseUrl={} path={} jobId={} message={}",
                    normalizeBaseUrl(),
                    normalizeJobsPath(),
                    jobId,
                    exception.getMessage()
            );
            throw new JobException(HttpStatus.BAD_GATEWAY, "WORKER_STATUS_REQUEST_FAILED", "Worker job status request failed.");
        }
    }

    private String normalizeBaseUrl() {
        String baseUrl = workerClientProperties.getBaseUrl();
        if (!StringUtils.hasText(baseUrl)) {
            throw new JobException(HttpStatus.SERVICE_UNAVAILABLE, "WORKER_NOT_CONFIGURED", "Worker base URL is not configured.");
        }
        return baseUrl.trim();
    }

    private String normalizeJobsPath() {
        String jobsPath = workerClientProperties.getJobsPath();
        if (!StringUtils.hasText(jobsPath)) {
            return "/jobs";
        }
        String trimmedPath = jobsPath.trim();
        return trimmedPath.startsWith("/") ? trimmedPath : "/" + trimmedPath;
    }

    private void applyAuthHeader(HttpHeaders headers) {
        String apiToken = workerClientProperties.getApiToken();
        if (StringUtils.hasText(apiToken)) {
            headers.setBearerAuth(apiToken.trim());
        }
    }
}
