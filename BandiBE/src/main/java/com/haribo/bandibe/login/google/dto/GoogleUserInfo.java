package com.haribo.bandibe.login.google.dto;

public record GoogleUserInfo(
        String id,
        String email,
        String name,
        String picture
) {
}
