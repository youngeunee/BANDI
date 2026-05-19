package com.haribo.bandibe.job.support;

import java.net.URI;
import java.util.Locale;
import org.springframework.util.StringUtils;

/** AI S3 URL·곡 제목·output 키 → `{title}_{악기}.pdf` 파일명 */
public final class JobOutputFileNames {

    private JobOutputFileNames() {
    }

    public static String resolveDownloadFileName(String jobTitle, String outputKey, String objectUrl) {
        String fromUrl = fileNameFromObjectUrl(objectUrl);
        if (StringUtils.hasText(fromUrl)) {
            return sanitizeFileName(fromUrl);
        }

        ScorePartCatalog.PartMeta meta = ScorePartCatalog.mapOutputKey(outputKey);
        String instrumentSlug = meta != null ? meta.instrumentSlug() : "score";
        String title = sanitizeTitleSegment(jobTitle);
        if (!StringUtils.hasText(title)) {
            title = "bandi";
        }
        return title + "_" + instrumentSlug + extensionForUrl(objectUrl, outputKey);
    }

    public static String fileNameFromObjectUrl(String objectUrl) {
        if (!StringUtils.hasText(objectUrl)) {
            return null;
        }
        try {
            String path = URI.create(objectUrl.trim()).getPath();
            if (!StringUtils.hasText(path)) {
                return null;
            }
            int slash = path.lastIndexOf('/');
            String name = slash >= 0 ? path.substring(slash + 1) : path;
            return StringUtils.hasText(name) ? name.trim() : null;
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }

    private static String extensionForUrl(String objectUrl, String outputKey) {
        String lower = objectUrl == null ? "" : objectUrl.toLowerCase(Locale.ROOT);
        if (lower.contains(".musicxml") || lower.contains(".mxl")) {
            return ".musicxml";
        }
        if (lower.contains(".zip")) {
            return ".zip";
        }
        if (outputKey != null && outputKey.endsWith("_musicxml")) {
            return ".musicxml";
        }
        return ".pdf";
    }

    private static String sanitizeTitleSegment(String title) {
        if (!StringUtils.hasText(title)) {
            return "";
        }
        String normalized = title.trim().replaceAll("[\\\\/:*?\"<>|]", "_").replaceAll("\\s+", "_");
        normalized = normalized.replaceAll("_+", "_");
        if (normalized.length() > 120) {
            normalized = normalized.substring(0, 120);
        }
        return normalized;
    }

    private static String sanitizeFileName(String fileName) {
        String normalized = fileName.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
        if (normalized.length() > 255) {
            normalized = normalized.substring(0, 255);
        }
        return normalized;
    }
}
