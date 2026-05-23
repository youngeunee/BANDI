package com.haribo.bandibe.auth.security;

import com.haribo.bandibe.auth.config.JwtProperties;
import com.haribo.bandibe.auth.domain.User;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import javax.crypto.SecretKey;
import org.springframework.stereotype.Component;

@Component
public class JwtTokenProvider {

    private final JwtProperties jwtProperties;
    private final SecretKey signingKey;

    public JwtTokenProvider(JwtProperties jwtProperties) {
        this.jwtProperties = jwtProperties;
        this.signingKey = Keys.hmacShaKeyFor(normalizeSecret(jwtProperties.getSecret()));
    }

    public String createAccessToken(User user) {
        return createToken(user, "access", jwtProperties.getAccessTokenValidity());
    }

    public String createRefreshToken(User user) {
        return createToken(user, "refresh", jwtProperties.getRefreshTokenValidity());
    }

    public Long getUserId(String token) {
        return Long.valueOf(parseClaims(token).getSubject());
    }

    public boolean isAccessToken(String token) {
        return "access".equals(parseClaims(token).get("type", String.class));
    }

    public boolean isRefreshToken(String token) {
        return "refresh".equals(parseClaims(token).get("type", String.class));
    }

    private String createToken(User user, String type, java.time.Duration validity) {
        Instant now = Instant.now();
        Instant expiresAt = now.plus(validity);

        return Jwts.builder()
                .subject(String.valueOf(user.getId()))
                .claim("type", type)
                .claim("provider", user.getProvider().name())
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt))
                .signWith(signingKey)
                .compact();
    }

    private Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(signingKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    private byte[] normalizeSecret(String secret) {
        byte[] keyBytes = secret.getBytes(StandardCharsets.UTF_8);
        if (keyBytes.length < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 bytes for HS256 signing.");
        }
        return keyBytes;
    }
}
