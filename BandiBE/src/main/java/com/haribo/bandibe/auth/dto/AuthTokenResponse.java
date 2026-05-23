package com.haribo.bandibe.auth.dto;

import com.haribo.bandibe.auth.domain.User;

public record AuthTokenResponse(
        String accessToken,
        String tokenType,
        long expiresIn,
        Long userId,
        String email
) {

    public static AuthTokenResponse bearer(String accessToken, long expiresIn, User user) {
        return new AuthTokenResponse(accessToken, "Bearer", expiresIn, user.getId(), user.getEmail());
    }
}
