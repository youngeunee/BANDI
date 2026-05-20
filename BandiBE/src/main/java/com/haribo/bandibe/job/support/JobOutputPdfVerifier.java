package com.haribo.bandibe.job.support;

import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.ScoreResult;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * S3 객체가 실제 PDF(%PDF)인지 검증합니다.
 * {@link JobOutputFileNames}의 URL/키 휴리스틱만으로는 MusicXML이 통과할 수 있어 다운로드·library 전에 사용합니다.
 */
@Component
@RequiredArgsConstructor
public class JobOutputPdfVerifier {

    private final S3PresignedFileService s3PresignedFileService;

    public boolean containsPdfBytes(String objectUrl) {
        if (!StringUtils.hasText(objectUrl)) {
            return false;
        }
        try {
            S3ObjectContent content = s3PresignedFileService.fetchObject(objectUrl.trim());
            return JobOutputPdfResolver.isPdfBytes(content.bytes());
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    public boolean isPdfOutputEntry(String outputKey, String objectUrl) {
        if (!JobOutputFileNames.isPdfOutputEntry(outputKey, objectUrl)) {
            return false;
        }
        return containsPdfBytes(objectUrl);
    }

    public boolean isPdfDownloadOutput(String outputKey, String objectUrl) {
        return isPdfDownloadOutput(outputKey, objectUrl, null);
    }

    public boolean isPdfDownloadOutput(String outputKey, String objectUrl, Map<String, String> outputs) {
        if (!JobOutputFileNames.isPdfDownloadOutput(outputKey, objectUrl, outputs)) {
            return false;
        }
        return containsPdfBytes(objectUrl);
    }

    public boolean isVerifiedPdfScoreResult(ScoreResult scoreResult) {
        if (scoreResult == null) {
            return false;
        }
        return isPdfOutputEntry(scoreResult.getOutputKey(), scoreResult.getS3Url());
    }

    /**
     * {@link JobOutputsCodec#resolvePrimaryResultUrl}와 동일 우선순위이나, S3 바이트가 PDF인 항목만 반환합니다.
     */
    public Optional<String> resolveVerifiedPrimaryPdfUrl(String jobS3Url, Map<String, String> outputs) {
        Map<String, String> safeOutputs = outputs == null ? Map.of() : outputs;
        if (!safeOutputs.isEmpty()) {
            String fullScorePdf = safeOutputs.get("full_score_pdf");
            if (isPdfDownloadOutput("full_score_pdf", fullScorePdf, safeOutputs)) {
                return Optional.of(fullScorePdf.trim());
            }
            return safeOutputs.entrySet().stream()
                    .filter(entry -> isPdfDownloadOutput(entry.getKey(), entry.getValue(), safeOutputs))
                    .map(Map.Entry::getValue)
                    .filter(StringUtils::hasText)
                    .map(String::trim)
                    .findFirst();
        }
        if (StringUtils.hasText(jobS3Url)
                && JobOutputPdfResolver.looksLikePdf(jobS3Url)
                && containsPdfBytes(jobS3Url)) {
            return Optional.of(jobS3Url.trim());
        }
        return Optional.empty();
    }

    /**
     * outputs에서 PDF 바이트 검증을 통과한 {@code *_pdf} 항목만 남깁니다.
     */
    public Map<String, String> filterVerifiedPdfOutputs(Map<String, String> outputs) {
        if (outputs == null || outputs.isEmpty()) {
            return Map.of();
        }
        Map<String, String> verified = new LinkedHashMap<>();
        outputs.forEach((key, value) -> {
            if (isPdfDownloadOutput(key, value, outputs)) {
                verified.put(key, value.trim());
            }
        });
        return verified;
    }
}
