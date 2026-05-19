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
            return direct.trim();
        }
        if (key.endsWith("_pdf")) {
            return null;
        }
        String pdfKey = key + "_pdf";
        String pdfUrl = outputs.get(pdfKey);
        return StringUtils.hasText(pdfUrl) ? pdfUrl.trim() : null;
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
            if (StringUtils.hasText(fromPart)) {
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
                if (StringUtils.hasText(siblingPdf)) {
                    return siblingPdf.trim();
                }
            }
        }

        return null;
    }

    public static boolean looksLikePdf(String urlOrName) {
        if (!StringUtils.hasText(urlOrName)) {
            return false;
        }
        String normalized = urlOrName.trim().toLowerCase(Locale.ROOT);
        return normalized.endsWith(".pdf") || normalized.contains(".pdf?");
    }

    public static boolean isPdfBytes(byte[] bytes) {
        return bytes != null
                && bytes.length >= 4
                && bytes[0] == '%'
                && bytes[1] == 'P'
                && bytes[2] == 'D'
                && bytes[3] == 'F';
    }
}
