package com.haribo.bandibe.login.google.controller;

import com.haribo.bandibe.auth.config.JwtProperties;
import com.haribo.bandibe.auth.controller.AuthController;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.security.JwtTokenProvider;
import com.haribo.bandibe.auth.service.SocialLoginService;
import com.haribo.bandibe.login.google.dto.GoogleUserInfo;
import com.haribo.bandibe.login.google.service.GoogleService;
import java.net.URI;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
@Slf4j
public class GoogleLoginController {

    private final GoogleService googleService;
    private final SocialLoginService socialLoginService;
    private final JwtTokenProvider jwtTokenProvider;
    private final JwtProperties jwtProperties;

    @Value("${google.client-id}")
    private String clientId;

    @Value("${google.redirect-uri}")
    private String redirectUri;

    @Value("${google.frontend-callback-url:http://localhost:3000/login}")
    private String frontendCallbackUrl;

    @GetMapping("/login/google")
    public ResponseEntity<Void> redirectToGoogleLogin(
            @RequestParam(value = "redirect_uri", required = false) String finalRedirectUri
    ) {
        if (!StringUtils.hasText(clientId) || !StringUtils.hasText(redirectUri)) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Google OAuth is not configured.");
        }

        UriComponentsBuilder locationBuilder = UriComponentsBuilder
                .fromUriString("https://accounts.google.com/o/oauth2/v2/auth")
                .queryParam("client_id", clientId)
                .queryParam("redirect_uri", redirectUri)
                .queryParam("response_type", "code")
                .queryParam("scope", "openid profile email");

        if (isAllowedFinalRedirectUri(finalRedirectUri)) {
            locationBuilder.queryParam("state", finalRedirectUri);
        }

        URI location = locationBuilder
                .build()
                .toUri();

        return ResponseEntity.status(HttpStatus.FOUND)
                .header(HttpHeaders.LOCATION, location.toString())
                .build();
    }

    @GetMapping("/login/google/callback")
    public ResponseEntity<Void> googleCallback(
            @RequestParam String code,
            @RequestParam(value = "state", required = false) String finalRedirectUri
    ) {
        String googleAccessToken = googleService.getAccessToken(code);
        GoogleUserInfo userInfo = googleService.getGoogleUserInfo(googleAccessToken);
        User user = socialLoginService.loginOrSignup(userInfo);
        String accessToken = jwtTokenProvider.createAccessToken(user);
        String refreshToken = jwtTokenProvider.createRefreshToken(user);

        log.info("Google login callback completed. userId={}, googleUserId={}", user.getId(), userInfo.id());

        String callbackUrl = isAllowedFinalRedirectUri(finalRedirectUri)
                ? finalRedirectUri
                : frontendCallbackUrl;

        URI location = UriComponentsBuilder
                .fromUriString(callbackUrl)
                .queryParam("provider", "google")
                .queryParam("accessToken", accessToken)
                .queryParam("tokenType", "Bearer")
                .queryParam("expiresIn", jwtProperties.getAccessTokenValidity().toSeconds())
                .queryParam("userId", user.getId())
                .queryParamIfPresent("email", Optional.ofNullable(user.getEmail()))
                .build()
                .encode()
                .toUri();

        return ResponseEntity.status(HttpStatus.FOUND)
                .header(HttpHeaders.LOCATION, location.toString())
                .header(HttpHeaders.SET_COOKIE, AuthController.refreshTokenCookie(
                        refreshToken,
                        jwtProperties.getRefreshTokenValidity()
                ).toString())
                .build();
    }

    private boolean isAllowedFinalRedirectUri(String uri) {
        if (!StringUtils.hasText(uri)) {
            return false;
        }

        try {
            URI parsedUri = URI.create(uri);
            String scheme = parsedUri.getScheme();
            String host = parsedUri.getHost();

            if ("https".equals(scheme) && host != null && host.endsWith(".chromiumapp.org")) {
                return true;
            }

            if ("https".equals(scheme) && "bandi.io.kr".equals(host)) {
                return true;
            }

            URI frontendCallbackUri = URI.create(frontendCallbackUrl);
            if (scheme != null
                    && host != null
                    && scheme.equals(frontendCallbackUri.getScheme())
                    && host.equals(frontendCallbackUri.getHost())
                    && parsedUri.getPort() == frontendCallbackUri.getPort()) {
                return true;
            }

            return "http".equals(scheme) && ("localhost".equals(host) || "127.0.0.1".equals(host));
        } catch (IllegalArgumentException exception) {
            return false;
        }
    }
}
