package com.haribo.bandibe.job.support;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import org.springframework.util.StringUtils;
import org.springframework.web.util.UriComponentsBuilder;

/** 동일 영상·곡 URL을 DB에서 찾기 위한 정규화·sourceKey 생성 */
public final class JobSourceKeyResolver {

    private JobSourceKeyResolver() {
    }

    /**
     * FE {@code normalizeJobUrl} 과 동일: 재생목록 list 쿼리·fragment 제거.
     */
    public static String normalizeJobUrl(String url) {
        if (!StringUtils.hasText(url)) {
            return url == null ? null : url.trim();
        }
        try {
            String normalized = UriComponentsBuilder.fromUriString(url.trim())
                    .replaceQueryParam("list")
                    .build(true)
                    .toUriString();
            int hash = normalized.indexOf('#');
            if (hash >= 0) {
                normalized = normalized.substring(0, hash);
            }
            if (normalized.endsWith("?")) {
                normalized = normalized.substring(0, normalized.length() - 1);
            }
            return normalized;
        } catch (IllegalArgumentException exception) {
            return url.trim();
        }
    }

    public static String resolveSourceKey(String url) {
        String normalized = normalizeJobUrl(url);
        if (!StringUtils.hasText(normalized)) {
            return normalized;
        }
        String videoId = extractYoutubeVideoId(normalized);
        if (StringUtils.hasText(videoId)) {
            return "yt:" + videoId.trim();
        }
        return "url:" + normalized.toLowerCase(Locale.ROOT);
    }

    public static String extractYoutubeVideoId(String url) {
        if (!StringUtils.hasText(url)) {
            return null;
        }
        try {
            URI uri = new URI(url.trim());
            String host = uri.getHost();
            if (host == null) {
                return null;
            }
            host = host.replaceFirst("(?i)^www\\.", "").toLowerCase(Locale.ROOT);
            if ("youtu.be".equals(host)) {
                String path = uri.getPath();
                if (!StringUtils.hasText(path)) {
                    return null;
                }
                String id = path.replaceFirst("^/+", "").split("/")[0];
                return StringUtils.hasText(id) ? id : null;
            }
            if ("youtube.com".equals(host) || "m.youtube.com".equals(host) || "music.youtube.com".equals(host)) {
                String fromQuery = parseQueryParam(uri.getQuery(), "v");
                if (StringUtils.hasText(fromQuery)) {
                    return fromQuery;
                }
                String path = uri.getPath();
                if (path != null && path.startsWith("/shorts/")) {
                    String id = path.substring("/shorts/".length()).split("/")[0];
                    return StringUtils.hasText(id) ? id : null;
                }
            }
        } catch (URISyntaxException exception) {
            return null;
        }
        return null;
    }

    private static String parseQueryParam(String query, String name) {
        if (!StringUtils.hasText(query)) {
            return null;
        }
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            String key = eq >= 0 ? pair.substring(0, eq) : pair;
            if (!name.equals(key)) {
                continue;
            }
            if (eq < 0 || eq == pair.length() - 1) {
                return "";
            }
            return pair.substring(eq + 1);
        }
        return null;
    }
}
