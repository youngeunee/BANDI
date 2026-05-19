package com.haribo.bandibe.job.support;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.haribo.bandibe.job.exception.JobException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.util.StringUtils;

public final class JobOutputsCodec {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final TypeReference<Map<String, String>> OUTPUTS_TYPE = new TypeReference<>() {};
    public static final String STEM_OUTPUT_KEY_PREFIX = "stem_";

    private JobOutputsCodec() {
    }

    /**
     * AI {@code stemUrls}를 {@code outputs} 맵에 {@code stem_*} 키로 합칩니다.
     * @deprecated {@link #mergeJobOutputs(Map, Map, Map)} 사용 — DB 기존 stem 보존
     */
    @Deprecated
    public static Map<String, String> mergeOutputsAndStemUrls(
            Map<String, String> outputs,
            Map<String, String> stemUrls
    ) {
        return mergeJobOutputs(null, outputs, stemUrls);
    }

    /**
     * job {@code outputs_json} 갱신용 — 기존 {@code stem_*}는 유지하고 PDF·stem URL을 병합합니다.
     * AI 폴링 응답에 {@code stemUrls}가 없어도 이미 저장된 stem이 지워지지 않습니다.
     */
    public static Map<String, String> mergeJobOutputs(
            Map<String, String> existingOutputs,
            Map<String, String> latestOutputs,
            Map<String, String> stemUrls
    ) {
        Map<String, String> merged = new LinkedHashMap<>();
        if (existingOutputs != null) {
            existingOutputs.forEach((key, value) -> {
                if (!StringUtils.hasText(key) || !StringUtils.hasText(value)) {
                    return;
                }
                String normalizedKey = key.trim();
                if (normalizedKey.startsWith(STEM_OUTPUT_KEY_PREFIX)) {
                    merged.put(normalizedKey, value.trim());
                }
            });
        }
        if (latestOutputs != null) {
            latestOutputs.forEach((key, value) -> {
                if (!StringUtils.hasText(key) || !StringUtils.hasText(value)) {
                    return;
                }
                String normalizedKey = key.trim();
                if (normalizedKey.startsWith(STEM_OUTPUT_KEY_PREFIX)) {
                    return;
                }
                merged.put(normalizedKey, value.trim());
            });
        }
        if (stemUrls != null) {
            stemUrls.forEach((key, value) -> {
                if (!StringUtils.hasText(key) || !StringUtils.hasText(value)) {
                    return;
                }
                String stemKey = key.trim();
                if (!stemKey.startsWith(STEM_OUTPUT_KEY_PREFIX)) {
                    stemKey = STEM_OUTPUT_KEY_PREFIX + stemKey;
                }
                merged.put(stemKey, value.trim());
            });
        }
        return merged;
    }

    public static boolean hasStemOutputKeys(Map<String, String> outputs) {
        if (outputs == null || outputs.isEmpty()) {
            return false;
        }
        return outputs.keySet().stream()
                .anyMatch(key -> key != null && key.startsWith(STEM_OUTPUT_KEY_PREFIX));
    }

    public static String serialize(Map<String, String> outputs) {
        if (outputs == null || outputs.isEmpty()) {
            return null;
        }
        Map<String, String> normalized = new LinkedHashMap<>();
        outputs.forEach((key, value) -> {
            if (StringUtils.hasText(key) && StringUtils.hasText(value)) {
                normalized.put(key.trim(), value.trim());
            }
        });
        if (normalized.isEmpty()) {
            return null;
        }
        try {
            return OBJECT_MAPPER.writeValueAsString(normalized);
        } catch (JsonProcessingException exception) {
            throw new JobException(HttpStatus.INTERNAL_SERVER_ERROR, "JOB_OUTPUTS_SERIALIZE_FAILED", "Failed to serialize job outputs.");
        }
    }

    public static Map<String, String> deserialize(String outputsJson) {
        if (!StringUtils.hasText(outputsJson)) {
            return Collections.emptyMap();
        }
        try {
            Map<String, String> parsed = OBJECT_MAPPER.readValue(outputsJson, OUTPUTS_TYPE);
            return parsed == null ? Collections.emptyMap() : parsed;
        } catch (JsonProcessingException exception) {
            throw new JobException(HttpStatus.INTERNAL_SERVER_ERROR, "JOB_OUTPUTS_DESERIALIZE_FAILED", "Failed to deserialize job outputs.");
        }
    }

    public static boolean hasOutputs(String outputsJson) {
        return !deserialize(outputsJson).isEmpty();
    }

    public static String resolvePrimaryResultUrl(String s3Url, Map<String, String> outputs) {
        if (outputs != null && !outputs.isEmpty()) {
            String fullScorePdf = outputs.get("full_score_pdf");
            if (StringUtils.hasText(fullScorePdf)
                    && JobOutputFileNames.isPdfDownloadOutput("full_score_pdf", fullScorePdf, outputs)) {
                return fullScorePdf.trim();
            }
            return outputs.entrySet().stream()
                    .filter(entry -> JobOutputFileNames.isPdfDownloadOutput(entry.getKey(), entry.getValue(), outputs))
                    .map(Map.Entry::getValue)
                    .filter(StringUtils::hasText)
                    .map(String::trim)
                    .findFirst()
                    .orElse(null);
        }
        if (StringUtils.hasText(s3Url) && JobOutputPdfResolver.looksLikePdf(s3Url)) {
            return s3Url.trim();
        }
        return null;
    }
}
