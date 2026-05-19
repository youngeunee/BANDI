package com.haribo.bandibe.job.support;

import com.haribo.bandibe.job.dto.ScoreResultRequest;
import java.net.URI;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.util.StringUtils;

/**
 * Maps AI pipeline {@code outputs} (e.g. {@code bass_musicxml}) to {@link ScoreResultRequest} rows.
 */
public final class JobOutputsScoreResultSync {

    private static final Set<String> SKIP_KEYS = Set.of("manifest", "source_mp3");

    private JobOutputsScoreResultSync() {
    }

    public static List<ScoreResultRequest> toScoreResultRequests(
            Long jobId,
            Map<String, String> outputs,
            String thumbnailUrl
    ) {
        if (outputs == null || outputs.isEmpty()) {
            return List.of();
        }

        List<ScoreResultRequest> results = new ArrayList<>();
        outputs.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .forEach(entry -> {
                    String key = entry.getKey();
                    String url = entry.getValue();
                    if (!StringUtils.hasText(key) || !StringUtils.hasText(url)) {
                        return;
                    }
                    if (SKIP_KEYS.contains(key)) {
                        return;
                    }
                    if (!key.endsWith("_musicxml")) {
                        return;
                    }

                    PartMapping mapping = mapOutputKey(key);
                    if (mapping == null) {
                        return;
                    }

                    results.add(new ScoreResultRequest(
                            mapping.partType(),
                            mapping.displayName(),
                            resolveFileName(jobId, key, url),
                            url.trim(),
                            thumbnailUrl
                    ));
                });
        return results;
    }

    private static PartMapping mapOutputKey(String outputKey) {
        return switch (outputKey) {
            case "drums_musicxml" -> new PartMapping("DRUMS", "드럼");
            case "bass_musicxml" -> new PartMapping("BASS", "베이스");
            case "guitar_melody_musicxml" -> new PartMapping("GUITAR1", "기타 멜로디");
            case "guitar_chords_musicxml" -> new PartMapping("GUITAR2", "기타 코드");
            case "piano_musicxml" -> new PartMapping("PIANO", "피아노");
            case "vocal_melody_musicxml" -> new PartMapping("VOCAL", "보컬");
            case "full_score_musicxml" -> new PartMapping("FULL_SCORE", "풀 스코어");
            default -> {
                if (!outputKey.endsWith("_musicxml")) {
                    yield null;
                }
                String stem = outputKey.substring(0, outputKey.length() - "_musicxml".length());
                String partType = stem.toUpperCase(Locale.ROOT).replace('-', '_');
                if (partType.length() > 50) {
                    partType = partType.substring(0, 50);
                }
                yield new PartMapping(partType, humanizeStem(stem));
            }
        };
    }

    private static String humanizeStem(String stem) {
        String normalized = stem.replace('_', ' ').trim();
        if (!StringUtils.hasText(normalized)) {
            return "악보";
        }
        return normalized.substring(0, 1).toUpperCase(Locale.ROOT) + normalized.substring(1);
    }

    private static String resolveFileName(Long jobId, String outputKey, String url) {
        try {
            String path = URI.create(url.trim()).getPath();
            if (StringUtils.hasText(path)) {
                int slash = path.lastIndexOf('/');
                String name = slash >= 0 ? path.substring(slash + 1) : path;
                if (StringUtils.hasText(name)) {
                    return name;
                }
            }
        } catch (IllegalArgumentException ignored) {
            // fall through to generated name
        }

        String safeKey = outputKey.replace("_musicxml", "");
        return "bandi-" + jobId + "-" + safeKey + ".musicxml";
    }

    private record PartMapping(String partType, String displayName) {
    }
}
