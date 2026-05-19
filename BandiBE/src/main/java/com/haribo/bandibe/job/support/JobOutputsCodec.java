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

    private JobOutputsCodec() {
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
            if (StringUtils.hasText(fullScorePdf)) {
                return fullScorePdf.trim();
            }
            String anyPdf = outputs.entrySet().stream()
                    .filter(entry -> entry.getKey().endsWith("_pdf"))
                    .map(Map.Entry::getValue)
                    .filter(StringUtils::hasText)
                    .map(String::trim)
                    .findFirst()
                    .orElse(null);
            if (StringUtils.hasText(anyPdf)) {
                return anyPdf;
            }
            String fullScore = outputs.get("full_score_musicxml");
            if (StringUtils.hasText(fullScore)) {
                return fullScore.trim();
            }
            return outputs.values().stream()
                    .filter(StringUtils::hasText)
                    .map(String::trim)
                    .findFirst()
                    .orElse(null);
        }
        return StringUtils.hasText(s3Url) ? s3Url.trim() : null;
    }
}
