package com.haribo.bandibe.job.support;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.util.StringUtils;

/**
 * PDF {@code outputKey} / {@code partType} → job {@code outputs}의 {@code stem_*} 키 후보.
 */
public final class StemOutputKeyResolver {

    private static final Map<String, List<String>> OUTPUT_KEY_TO_STEM_KEYS = Map.of(
            "drums_pdf", List.of("stem_drums"),
            "bass_pdf", List.of("stem_bass"),
            "piano_pdf", List.of("stem_piano"),
            "guitar_melody_pdf", List.of("stem_guitar", "stem_other"),
            "guitar_chords_pdf", List.of("stem_guitar", "stem_other"),
            "vocal_melody_pdf", List.of("stem_vocals", "stem_vocal")
    );

    private static final Map<String, List<String>> PART_TYPE_TO_STEM_KEYS = Map.of(
            "DRUMS", List.of("stem_drums"),
            "BASS", List.of("stem_bass"),
            "PIANO", List.of("stem_piano"),
            "GUITAR1", List.of("stem_guitar", "stem_other"),
            "GUITAR2", List.of("stem_guitar", "stem_other"),
            "VOCAL", List.of("stem_vocals", "stem_vocal")
    );

    private StemOutputKeyResolver() {
    }

    public static List<String> resolveCandidates(String outputKey, String partType) {
        String normalizedKey = StringUtils.hasText(outputKey) ? outputKey.trim() : null;
        if ("full_score_pdf".equals(normalizedKey)) {
            return List.of();
        }

        if (normalizedKey != null && OUTPUT_KEY_TO_STEM_KEYS.containsKey(normalizedKey)) {
            return OUTPUT_KEY_TO_STEM_KEYS.get(normalizedKey);
        }

        String normalizedPart = StringUtils.hasText(partType) ? partType.trim().toUpperCase(Locale.ROOT) : null;
        if (normalizedPart != null && PART_TYPE_TO_STEM_KEYS.containsKey(normalizedPart)) {
            return PART_TYPE_TO_STEM_KEYS.get(normalizedPart);
        }

        if (normalizedKey != null && normalizedKey.endsWith("_pdf")) {
            String slug = normalizedKey.substring(0, normalizedKey.length() - "_pdf".length());
            return List.of("stem_" + slug);
        }

        return List.of();
    }

    public static String pickStemUrl(Map<String, String> outputs, List<String> candidates) {
        if (outputs == null || outputs.isEmpty() || candidates == null || candidates.isEmpty()) {
            return null;
        }
        for (String key : candidates) {
            String url = outputs.get(key);
            if (StringUtils.hasText(url)) {
                return url.trim();
            }
        }
        return null;
    }

    public static String resolveStemContentType(String stemUrl, String s3ContentType) {
        if (StringUtils.hasText(s3ContentType) && !"application/octet-stream".equalsIgnoreCase(s3ContentType.trim())) {
            return s3ContentType.trim();
        }
        if (stemUrl != null && stemUrl.toLowerCase(Locale.ROOT).contains(".mp3")) {
            return "audio/mpeg";
        }
        return "audio/wav";
    }
}
