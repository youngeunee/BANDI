package com.haribo.bandibe.file.config;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.StringUtils;
import org.springframework.util.unit.DataSize;

@Getter
@Setter
@ConfigurationProperties(prefix = "app.file")
public class FileUploadProperties {

    private Map<String, Set<String>> allowedExtensionMimeTypes = defaultAllowedExtensionMimeTypes();
    // TODO: WAV 무압축 파일은 5분 초과 시 100MB+가 될 수 있음. 현재 단일 PUT Presigned URL 방식은 대용량에 부적합하므로 S3 Multipart Upload 방식 전환 고려 필요
    private DataSize maxSize = DataSize.ofMegabytes(30);
    private S3 s3 = new S3();

    public void setAllowedExtensionMimeTypes(Map<String, Set<String>> allowedExtensionMimeTypes) {
        this.allowedExtensionMimeTypes = normalizeAllowedExtensionMimeTypes(allowedExtensionMimeTypes);
    }

    public Set<String> getAllowedMimeTypes(String extension) {
        return allowedExtensionMimeTypes.getOrDefault(normalizeToken(extension), Set.of());
    }

    private static Map<String, Set<String>> defaultAllowedExtensionMimeTypes() {
        Map<String, Set<String>> defaults = new LinkedHashMap<>();
        defaults.put("pdf", Set.of("application/pdf"));
        defaults.put("mid", Set.of("audio/midi", "audio/x-midi", "audio/mid", "audio/sp-midi"));
        defaults.put("midi", Set.of("audio/midi", "audio/x-midi", "audio/mid", "audio/sp-midi"));
        defaults.put("xml", Set.of("application/xml", "text/xml"));
        defaults.put("musicxml", Set.of("application/vnd.recordare.musicxml+xml", "application/xml", "text/xml"));
        defaults.put("mxl", Set.of("application/vnd.recordare.musicxml", "application/vnd.recordare.musicxml+xml", "application/xml"));
        defaults.put("mp3", Set.of("audio/mpeg", "audio/mp3"));
        defaults.put("m4a", Set.of("audio/mp4", "audio/x-m4a"));
        defaults.put("wav", Set.of("audio/wav", "audio/x-wav", "audio/wave"));
        return defaults;
    }

    private static Map<String, Set<String>> normalizeAllowedExtensionMimeTypes(Map<String, Set<String>> source) {
        Map<String, Set<String>> normalized = new LinkedHashMap<>();
        if (source == null) {
            return normalized;
        }

        source.forEach((extension, mimeTypes) -> {
            String normalizedExtension = normalizeToken(extension);
            if (!StringUtils.hasText(normalizedExtension) || mimeTypes == null || mimeTypes.isEmpty()) {
                return;
            }

            Set<String> normalizedMimeTypes = new LinkedHashSet<>();
            mimeTypes.stream()
                    .map(FileUploadProperties::normalizeToken)
                    .filter(StringUtils::hasText)
                    .forEach(normalizedMimeTypes::add);

            if (!normalizedMimeTypes.isEmpty()) {
                normalized.put(normalizedExtension, normalizedMimeTypes);
            }
        });

        return normalized;
    }

    private static String normalizeToken(String value) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        return value.trim().toLowerCase(Locale.ROOT);
    }

    @Getter
    @Setter
    public static class S3 {
        private String bucket;
        private String region;
        private String tmpKeyPrefix;
        private String finalKeyPrefix;
        private Duration presignDuration;
    }
}
