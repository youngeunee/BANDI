package com.haribo.bandibe.auth.dto;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;

public record AuthUserResponse(
        Long id,
        AuthProvider provider,
        String providerUserId,
        String email,
        String name,
        String pictureUrl
) {

    public static AuthUserResponse from(User user) {
        return new AuthUserResponse(
                user.getId(),
                user.getProvider(),
                user.getProviderUserId(),
                user.getEmail(),
                user.getName(),
                user.getPictureUrl()
        );
    }
}
