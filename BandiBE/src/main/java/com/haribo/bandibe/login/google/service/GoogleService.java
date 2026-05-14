package com.haribo.bandibe.login.google.service;

import static org.springframework.http.HttpStatus.BAD_GATEWAY;
import static org.springframework.http.HttpStatus.INTERNAL_SERVER_ERROR;

import com.fasterxml.jackson.databind.JsonNode;
import com.haribo.bandibe.login.google.dto.GoogleUserInfo;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@Service
@Slf4j
public class GoogleService {

    private final RestClient restClient;

    @Value("${google.client-id}")
    private String clientId;

    @Value("${google.client-secret:}")
    private String clientSecret;

    @Value("${google.redirect-uri}")
    private String redirectUri;

    public GoogleService(RestClient.Builder restClientBuilder) {
        this.restClient = restClientBuilder.build();
    }

    public String getAccessToken(String code) {
        assertGoogleOAuthConfigured();

        MultiValueMap<String, String> params = new LinkedMultiValueMap<>();
        params.add("grant_type", "authorization_code");
        params.add("client_id", clientId);
        params.add("redirect_uri", redirectUri);
        params.add("code", code);

        if (StringUtils.hasText(clientSecret)) {
            params.add("client_secret", clientSecret);
        }

        JsonNode response = restClient.post()
                .uri("https://oauth2.googleapis.com/token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(params)
                .retrieve()
                .onStatus(status -> status.is4xxClientError() || status.is5xxServerError(),
                        (request, errorResponse) -> {
                            log.error("Google token exchange failed. status={}", errorResponse.getStatusCode());
                            throw new ResponseStatusException(BAD_GATEWAY, "Failed to exchange Google authorization code.");
                        })
                .body(JsonNode.class);

        if (response == null || !response.hasNonNull("access_token")) {
            throw new ResponseStatusException(BAD_GATEWAY, "Google token response did not include an access token.");
        }
        return response.get("access_token").asText();
    }

    public GoogleUserInfo getGoogleUserInfo(String accessToken) {
        JsonNode response = restClient.get()
                .uri("https://www.googleapis.com/oauth2/v2/userinfo")
                .headers(headers -> headers.setBearerAuth(accessToken))
                .retrieve()
                .onStatus(status -> status.is4xxClientError() || status.is5xxServerError(),
                        (request, errorResponse) -> {
                            log.error("Google userinfo request failed. status={}", errorResponse.getStatusCode());
                            throw new ResponseStatusException(BAD_GATEWAY, "Failed to fetch Google user info.");
                        })
                .body(JsonNode.class);

        if (response == null || !response.hasNonNull("id")) {
            throw new ResponseStatusException(BAD_GATEWAY, "Google user info response did not include an id.");
        }

        return new GoogleUserInfo(
                response.get("id").asText(),
                textValue(response, "email"),
                textValue(response, "name"),
                textValue(response, "picture")
        );
    }

    private void assertGoogleOAuthConfigured() {
        if (!StringUtils.hasText(clientId) || !StringUtils.hasText(redirectUri)) {
            throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "Google OAuth is not configured.");
        }
    }

    private String textValue(JsonNode jsonNode, String fieldName) {
        return jsonNode.hasNonNull(fieldName) ? jsonNode.get(fieldName).asText() : null;
    }
}
