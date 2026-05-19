package com.haribo.bandibe.job.support;

import java.net.URI;
import java.util.Locale;
import java.util.Map;
import org.springframework.util.StringUtils;

/** AI S3 URL·곡 제목·output 키 → `{title}_{악기}.pdf` 파일명 */
public final class JobOutputFileNames {

    private JobOutputFileNames() {
    }

    public static String resolveDownloadFileName(String jobTitle, String outputKey, String objectUrl) {
        String normalizedKey = normalizeOutputKey(outputKey);
        String fromUrl = fileNameFromObjectUrl(objectUrl);
        if (StringUtils.hasText(fromUrl)) {
            return ensureExtensionForOutputKey(sanitizeFileName(fromUrl), normalizedKey);
        }

        ScorePartCatalog.PartMeta meta = ScorePartCatalog.mapOutputKey(normalizedKey);
        String instrumentSlug = meta != null ? meta.instrumentSlug() : "score";
        String title = sanitizeTitleSegment(jobTitle);
        if (!StringUtils.hasText(title)) {
            title = "bandi";
        }
        return title + "_" + instrumentSlug + extensionForOutputKey(normalizedKey, objectUrl);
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

    /** outputs 키·URL 기준으로 PDF만 내려받을지 판별 */
    public static boolean isPdfDownloadOutput(String outputKey, String objectUrl) {
        return isPdfDownloadOutput(outputKey, objectUrl, null);
    }

    /**
     * AI outputs의 {@code *_pdf} 항목이 PDF로 취급 가능한지.
     * URL에 {@code .pdf}가 없어도 키가 {@code *_pdf}이면 musicxml/mp3/zip 등만 아니면 허용합니다.
     */
    public static boolean isPdfOutputEntry(String outputKey, String objectUrl) {
        if (!StringUtils.hasText(objectUrl)) {
            return false;
        }
        if (looksLikeMusicXmlUrl(objectUrl) || JobOutputPdfResolver.looksLikeNonPdf(objectUrl)) {
            return false;
        }
        String key = normalizeOutputKey(outputKey);
        if (StringUtils.hasText(key) && key.endsWith("_pdf")) {
            return true;
        }
        return JobOutputPdfResolver.looksLikePdf(objectUrl);
    }

    /**
     * PDF 다운로드 대상 여부.
     * {@code outputs}에 {@code *_pdf}가 하나라도 있으면 {@code *_pdf} 키만 허용합니다.
     */
    public static boolean isPdfDownloadOutput(String outputKey, String objectUrl, Map<String, String> outputs) {
        if (!isPdfOutputEntry(outputKey, objectUrl)) {
            return false;
        }
        String key = normalizeOutputKey(outputKey);
        if (StringUtils.hasText(key) && isNonScoreDownloadKey(key)) {
            return false;
        }
        if (outputs != null && !outputs.isEmpty() && hasPdfOutputKeys(outputs)) {
            return StringUtils.hasText(key) && key.endsWith("_pdf");
        }
        if (StringUtils.hasText(key) && key.endsWith("_pdf")) {
            return true;
        }
        return JobOutputPdfResolver.looksLikePdf(objectUrl);
    }

    private static boolean hasPdfOutputKeys(Map<String, String> outputs) {
        return outputs.keySet().stream().anyMatch(key -> key != null && key.endsWith("_pdf"));
    }

    private static boolean isNonScoreDownloadKey(String key) {
        return key.endsWith("_musicxml")
                || key.endsWith("_midi")
                || "manifest".equals(key)
                || "source_mp3".equals(key)
                || key.startsWith("source_")
                || key.startsWith("stem_");
    }

    private static boolean looksLikeMusicXmlUrl(String objectUrl) {
        String lower = objectUrl.trim().toLowerCase(Locale.ROOT);
        return lower.contains(".musicxml") || lower.contains(".mxl");
    }

    private static String extensionForOutputKey(String outputKey, String objectUrl) {
        if (outputKey != null && outputKey.endsWith("_pdf")) {
            return ".pdf";
        }
        if (outputKey != null && outputKey.endsWith("_musicxml")) {
            return ".musicxml";
        }
        String fromPath = extensionFromBasename(fileNameFromObjectUrl(objectUrl));
        return fromPath != null ? fromPath : ".pdf";
    }

    private static String extensionFromBasename(String basename) {
        if (!StringUtils.hasText(basename)) {
            return null;
        }
        int dot = basename.lastIndexOf('.');
        if (dot < 0 || dot >= basename.length() - 1) {
            return null;
        }
        String ext = basename.substring(dot).toLowerCase(Locale.ROOT);
        return switch (ext) {
            case ".pdf" -> ".pdf";
            case ".musicxml", ".mxl" -> ".musicxml";
            case ".zip" -> ".zip";
            default -> null;
        };
    }

    private static String ensureExtensionForOutputKey(String fileName, String outputKey) {
        if (!StringUtils.hasText(fileName)) {
            return fileName;
        }
        String lower = fileName.toLowerCase(Locale.ROOT);
        if (outputKey != null && outputKey.endsWith("_pdf")) {
            if (lower.endsWith(".pdf")) {
                return fileName;
            }
            int dot = fileName.lastIndexOf('.');
            String base = dot > 0 ? fileName.substring(0, dot) : fileName;
            return base + ".pdf";
        }
        if (outputKey != null && outputKey.endsWith("_musicxml")) {
            if (lower.endsWith(".musicxml") || lower.endsWith(".mxl")) {
                return fileName;
            }
            int dot = fileName.lastIndexOf('.');
            String base = dot > 0 ? fileName.substring(0, dot) : fileName;
            return base + ".musicxml";
        }
        return fileName;
    }

    private static String normalizeOutputKey(String outputKey) {
        return outputKey == null ? null : outputKey.trim();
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
