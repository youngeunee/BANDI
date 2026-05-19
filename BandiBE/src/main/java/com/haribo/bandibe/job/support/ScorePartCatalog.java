package com.haribo.bandibe.job.support;

import java.util.Locale;
import org.springframework.util.StringUtils;

/** AI {@code outputs} 키·partType·표시명·파일명 stem */
public final class ScorePartCatalog {

    private ScorePartCatalog() {
    }

    public static PartMeta mapOutputKey(String outputKey) {
        if (!StringUtils.hasText(outputKey)) {
            return null;
        }
        String normalized = outputKey.trim();
        String musicxmlKey = normalized.endsWith("_pdf")
                ? normalized.substring(0, normalized.length() - "_pdf".length()) + "_musicxml"
                : normalized;

        return switch (musicxmlKey) {
            case "drums_musicxml" -> new PartMeta("DRUMS", "드럼", "drums", normalized);
            case "bass_musicxml" -> new PartMeta("BASS", "베이스", "bass", normalized);
            case "guitar_melody_musicxml" -> new PartMeta("GUITAR1", "기타 멜로디", "guitar_melody", normalized);
            case "guitar_chords_musicxml" -> new PartMeta("GUITAR2", "기타 코드", "guitar_chords", normalized);
            case "piano_musicxml" -> new PartMeta("PIANO", "피아노", "piano", normalized);
            case "vocal_melody_musicxml" -> new PartMeta("VOCAL", "보컬", "vocal_melody", normalized);
            case "full_score_musicxml" -> new PartMeta("FULL_SCORE", "풀 스코어", "full_score", normalized);
            default -> {
                if (!musicxmlKey.endsWith("_musicxml")) {
                    yield null;
                }
                String stem = musicxmlKey.substring(0, musicxmlKey.length() - "_musicxml".length());
                String partType = stem.toUpperCase(Locale.ROOT).replace('-', '_');
                if (partType.length() > 50) {
                    partType = partType.substring(0, 50);
                }
                yield new PartMeta(partType, humanizeStem(stem), stem, normalized);
            }
        };
    }

    public static String pdfOutputKeyForPartType(String partType) {
        if (!StringUtils.hasText(partType)) {
            return null;
        }
        return switch (partType.trim().toUpperCase(Locale.ROOT)) {
            case "DRUMS" -> "drums_pdf";
            case "BASS" -> "bass_pdf";
            case "GUITAR1" -> "guitar_melody_pdf";
            case "GUITAR2" -> "guitar_chords_pdf";
            case "PIANO" -> "piano_pdf";
            case "VOCAL" -> "vocal_melody_pdf";
            case "FULL_SCORE" -> "full_score_pdf";
            default -> null;
        };
    }

    public static String instrumentIdForPartType(String partType) {
        if (!StringUtils.hasText(partType)) {
            return null;
        }
        return switch (partType.trim().toUpperCase(Locale.ROOT)) {
            case "GUITAR1" -> "guitar1";
            case "GUITAR2" -> "guitar2";
            case "DRUMS" -> "drums";
            case "BASS" -> "bass";
            case "PIANO" -> "piano";
            case "VOCAL" -> "vocal";
            case "FULL_SCORE" -> "full_score";
            default -> null;
        };
    }

    private static String humanizeStem(String stem) {
        String normalized = stem.replace('_', ' ').trim();
        if (!StringUtils.hasText(normalized)) {
            return "악보";
        }
        return normalized.substring(0, 1).toUpperCase(Locale.ROOT) + normalized.substring(1);
    }

    public record PartMeta(String partType, String displayName, String instrumentSlug, String outputKey) {
    }
}
