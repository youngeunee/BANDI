package com.haribo.bandibe.file.dto;

import java.util.Map;

public record FilePresignResponse(
        String uploadUrl,
        String key,
        String method,
        String contentType,
        long expiresInSeconds,
        Map<String, String> headers
) {
}
