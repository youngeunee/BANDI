package com.haribo.bandibe.attendance.service;

import com.haribo.bandibe.ai.config.AiClientProperties;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.MultipartBodyBuilder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

@Component
@RequiredArgsConstructor
public class FaceEmbeddingClient {

    private final RestClient.Builder restClientBuilder;
    private final AiClientProperties aiClientProperties;

    public List<Double> extract(byte[] imageBytes, String contentType) {
        MultipartBodyBuilder body = new MultipartBodyBuilder();
        body.part("file", new ByteArrayResource(imageBytes) {
                    @Override
                    public String getFilename() {
                        return "face.jpg";
                    }
                })
                .contentType(MediaType.parseMediaType(contentType));

        try {
            FaceEmbeddingResponse response = restClientBuilder.clone()
                    .baseUrl(normalizeBaseUrl())
                    .build()
                    .post()
                    .uri(normalizePath(aiClientProperties.getFaceEmbeddingPath()))
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(body.build())
                    .retrieve()
                    .body(FaceEmbeddingResponse.class);
            if (response == null || response.embedding() == null || response.embedding().isEmpty()) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Face embedding response is empty.");
            }
            return response.embedding();
        } catch (RestClientResponseException exception) {
            if (exception.getStatusCode().is4xxClientError()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Face was not detected.");
            }
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Face embedding request failed.");
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Face embedding server is unavailable.");
        }
    }

    private String normalizeBaseUrl() {
        String baseUrl = aiClientProperties.getBaseUrl();
        if (!StringUtils.hasText(baseUrl)) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI base URL is not configured.");
        }
        return baseUrl.trim().replaceAll("/+$", "");
    }

    private String normalizePath(String path) {
        if (!StringUtils.hasText(path)) {
            return "/face/embedding";
        }
        String trimmed = path.trim();
        return trimmed.startsWith("/") ? trimmed : "/" + trimmed;
    }

    private record FaceEmbeddingResponse(List<Double> embedding, Integer dimension) {
    }
}
