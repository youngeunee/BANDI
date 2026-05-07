package com.haribo.bandibe.ai.service;

import com.haribo.bandibe.ai.config.AiClientProperties;
import com.haribo.bandibe.ai.dto.AiProcessRequest;
import com.haribo.bandibe.ai.exception.AiProcessingException;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@RequiredArgsConstructor
@Service
public class AiProcessingService {

    private static final String MP3_EXTENSION = ".mp3";
    private static final byte[] PLACEHOLDER_PDF = buildPlaceholderPdf();

    private final RestClient.Builder restClientBuilder;
    private final AiClientProperties aiClientProperties;

    public byte[] process(AiProcessRequest request) {
        validateRequest(request);
        if (!StringUtils.hasText(aiClientProperties.getBaseUrl())) {
            return PLACEHOLDER_PDF;
        }

        //TODO: 이 부분은 AI가 좀 더 진행된 이후로 수정할 것 (restClient 사용할지 다른 거 사용할지)
        try {
            return restClientBuilder.clone()
                    .baseUrl(aiClientProperties.getBaseUrl().trim())
                    .build()
                    .post()
                    .uri(normalizeProcessPath())
                    .headers(headers -> applyAuthHeader(headers, aiClientProperties.getApiKey()))
                    .body(request)
                    .retrieve()
                    .body(byte[].class);
        } catch (RestClientException exception) {
            throw new AiProcessingException(
                    HttpStatus.BAD_GATEWAY,
                    "AI_PROCESSING_FAILED",
                    "AI processing request failed."
            );
        }
    }

    private void validateRequest(AiProcessRequest request) {
        if (request == null) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_REQUEST_REQUIRED", "AI process request is required.");
        }

        validateS3Object(request.bucket(), request.key());
    }

    private void validateS3Object(String bucket, String key) {
        if (!StringUtils.hasText(bucket)) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_BUCKET_REQUIRED", "bucket is required.");
        }
        if (!StringUtils.hasText(key)) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_KEY_REQUIRED", "key is required.");
        }
        if (!hasMp3Extension(key)) {
            throw new AiProcessingException(HttpStatus.BAD_REQUEST, "AI_SOURCE_NOT_MP3", "Only mp3 inputs are supported.");
        }
    }

    private boolean hasMp3Extension(String value) {
        return StringUtils.hasText(value) && value.trim().toLowerCase(Locale.ROOT).endsWith(MP3_EXTENSION);
    }

    private String normalizeProcessPath() {
        String processPath = aiClientProperties.getProcessPath();
        if (!StringUtils.hasText(processPath)) {
            return "/process";
        }
        String trimmedPath = processPath.trim();
        return trimmedPath.startsWith("/") ? trimmedPath : "/" + trimmedPath;
    }

    private void applyAuthHeader(HttpHeaders headers, String apiKey) {
        if (StringUtils.hasText(apiKey)) {
            headers.setBearerAuth(apiKey.trim());
        }
    }

    private static byte[] buildPlaceholderPdf() {
        String content = "BT /F1 18 Tf 40 80 Td (Bandi AI placeholder result) Tj ET\n";
        String[] objects = {
                "<< /Type /Catalog /Pages 2 0 R >>",
                "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
                "<< /Length " + content.getBytes(StandardCharsets.US_ASCII).length + " >>\nstream\n" + content + "endstream",
                "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
        };

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        List<Integer> offsets = new ArrayList<>();
        writeAscii(output, "%PDF-1.4\n");
        for (int i = 0; i < objects.length; i++) {
            offsets.add(output.size());
            writeAscii(output, (i + 1) + " 0 obj\n" + objects[i] + "\nendobj\n");
        }

        int xrefOffset = output.size();
        writeAscii(output, "xref\n0 6\n0000000000 65535 f \n");
        for (Integer offset : offsets) {
            writeAscii(output, String.format("%010d 00000 n \n", offset));
        }
        writeAscii(output, "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" + xrefOffset + "\n%%EOF\n");
        return output.toByteArray();
    }

    private static void writeAscii(ByteArrayOutputStream output, String value) {
        output.writeBytes(value.getBytes(StandardCharsets.US_ASCII));
    }
}
