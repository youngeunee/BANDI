package com.haribo.bandibe.job.support;

import java.util.Locale;
import java.util.Map;
import org.springframework.util.StringUtils;

/** job outputs / 저장 URL에서 PDF 뷰어용 S3 객체 URL을 고릅니다. */
public final class JobOutputPdfResolver {

    private JobOutputPdfResolver() {
    }

    public static String resolvePdfUrlByOutputKey(Map<String, String> outputs, String outputKey) {
        if (outputs == null || outputs.isEmpty() || !StringUtils.hasText(outputKey)) {
            return null;
        }
        String key = outputKey.trim();
        String direct = outputs.get(key);
        if (StringUtils.hasText(direct)) {
            String trimmed = direct.trim();
            return JobOutputFileNames.isPdfOutputEntry(key, trimmed) ? trimmed : null;
        }
        if (key.endsWith("_pdf")) {
            return null;
        }
        String pdfKey = key + "_pdf";
        String pdfUrl = outputs.get(pdfKey);
        if (!StringUtils.hasText(pdfUrl)) {
            return null;
        }
        String trimmed = pdfUrl.trim();
        return JobOutputFileNames.isPdfOutputEntry(pdfKey, trimmed) ? trimmed : null;
    }

    public static String resolvePdfUrl(String storedResultUrl, Map<String, String> outputs, String partType) {
        if (looksLikePdf(storedResultUrl)) {
            return storedResultUrl.trim();
        }
        if (outputs == null || outputs.isEmpty()) {
            return null;
        }

        String pdfKey = ScorePartCatalog.pdfOutputKeyForPartType(partType);
        if (pdfKey != null) {
            String fromPart = outputs.get(pdfKey);
            if (StringUtils.hasText(fromPart) && looksLikePdf(fromPart)) {
                return fromPart.trim();
            }
        }

        if (StringUtils.hasText(storedResultUrl)) {
            String trimmed = storedResultUrl.trim();
            for (Map.Entry<String, String> entry : outputs.entrySet()) {
                if (!trimmed.equals(entry.getValue())) {
                    continue;
                }
                String key = entry.getKey();
                if (!key.endsWith("_musicxml")) {
                    continue;
                }
                String siblingPdfKey = key.substring(0, key.length() - "_musicxml".length()) + "_pdf";
                String siblingPdf = outputs.get(siblingPdfKey);
                if (StringUtils.hasText(siblingPdf) && looksLikePdf(siblingPdf)) {
                    return siblingPdf.trim();
                }
            }
        }

        return null;
    }

    public static boolean looksLikeNonPdf(String urlOrName) {
        if (!StringUtils.hasText(urlOrName)) {
            return false;
        }
        String normalized = urlOrName.trim().toLowerCase(Locale.ROOT);
        return normalized.contains(".musicxml")
                || normalized.contains(".mxl")
                || normalized.contains(".mp3")
                || normalized.contains(".zip")
                || (normalized.contains(".mid") && !normalized.contains(".pdf"));
    }

    public static boolean looksLikePdf(String urlOrName) {
        if (!StringUtils.hasText(urlOrName) || looksLikeNonPdf(urlOrName)) {
            return false;
        }
        String normalized = urlOrName.trim().toLowerCase(Locale.ROOT);
        return normalized.endsWith(".pdf") || normalized.contains(".pdf?");
    }

    public static boolean isPdfBytes(byte[] bytes) {
        if (bytes == null || bytes.length < 4) {
            return false;
        }
        if (looksLikeMusicXmlBytes(bytes)) {
            return false;
        }
        return bytes[0] == '%'
                && bytes[1] == 'P'
                && bytes[2] == 'D'
                && bytes[3] == 'F';
    }

    /** MusicXML은 {@code <?xml} 또는 {@code <score-partwise} 등으로 시작합니다. */
    public static boolean looksLikeMusicXmlBytes(byte[] bytes) {
        if (bytes == null || bytes.length < 2) {
            return false;
        }
        int index = 0;
        while (index < bytes.length) {
            byte value = bytes[index];
            if (value == ' ' || value == '\n' || value == '\r' || value == '\t') {
                index++;
                continue;
            }
            break;
        }
        if (index >= bytes.length) {
            return false;
        }
        if (bytes[index] != '<') {
            return false;
        }
        if (index + 4 < bytes.length
                && bytes[index + 1] == '?'
                && bytes[index + 2] == 'x'
                && bytes[index + 3] == 'm'
                && bytes[index + 4] == 'l') {
            return true;
        }
        String prefix = new String(bytes, index, Math.min(bytes.length - index, 32), java.nio.charset.StandardCharsets.UTF_8)
                .toLowerCase(Locale.ROOT);
        return prefix.startsWith("<score")
                || prefix.startsWith("<xml")
                || prefix.contains("musicxml");
    }
}
