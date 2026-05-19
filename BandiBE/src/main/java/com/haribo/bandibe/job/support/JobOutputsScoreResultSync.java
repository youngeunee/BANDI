package com.haribo.bandibe.job.support;

import com.haribo.bandibe.job.dto.ScoreResultRequest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.util.StringUtils;

/**
 * Maps AI pipeline {@code outputs} (e.g. {@code bass_pdf}) to {@link ScoreResultRequest} rows.
 */
public final class JobOutputsScoreResultSync {

    private static final Set<String> SKIP_KEYS = Set.of("manifest", "source_mp3");

    private JobOutputsScoreResultSync() {
    }

    public static List<ScoreResultRequest> toScoreResultRequests(
            Long jobId,
            String jobTitle,
            Map<String, String> outputs,
            String thumbnailUrl
    ) {
        if (outputs == null || outputs.isEmpty()) {
            return List.of();
        }

        boolean preferPdf = outputs.keySet().stream().anyMatch(key -> key.endsWith("_pdf"));
        String requiredSuffix = preferPdf ? "_pdf" : "_musicxml";

        List<ScoreResultRequest> results = new ArrayList<>();
        outputs.entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .forEach(entry -> {
                    String key = entry.getKey();
                    String url = entry.getValue();
                    if (!StringUtils.hasText(key) || !StringUtils.hasText(url)) {
                        return;
                    }
                    if (SKIP_KEYS.contains(key) || key.startsWith("source_")) {
                        return;
                    }
                    if (!key.endsWith(requiredSuffix)) {
                        return;
                    }
                    if (preferPdf && !JobOutputFileNames.isPdfDownloadOutput(key, url, outputs)) {
                        return;
                    }

                    ScorePartCatalog.PartMeta meta = ScorePartCatalog.mapOutputKey(key);
                    if (meta == null) {
                        return;
                    }

                    results.add(new ScoreResultRequest(
                            meta.partType(),
                            meta.displayName(),
                            JobOutputFileNames.resolveDownloadFileName(jobTitle, key, url),
                            url.trim(),
                            thumbnailUrl,
                            meta.outputKey()
                    ));
                });
        return results;
    }
}
