package com.haribo.bandibe.ai;

import com.haribo.bandibe.ai.dto.AiProcessRequest;
import com.haribo.bandibe.ai.dto.AiUrlProcessRequest;
import com.haribo.bandibe.ai.service.AiProcessingService;
import com.haribo.bandibe.ai.service.UrlMp3StorageService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/ai")
public class AiController {

    private final AiProcessingService aiProcessingService;
    private final UrlMp3StorageService urlMp3StorageService;

    @PostMapping("/process")
    public ResponseEntity<byte[]> process(@Valid @RequestBody AiProcessRequest request) {
        return pdfResponse(aiProcessingService.process(request));
    }

    @PostMapping("/process-url")
    public ResponseEntity<byte[]> processUrl(@Valid @RequestBody AiUrlProcessRequest request) {
        AiProcessRequest storedMp3 = urlMp3StorageService.store(request.url());
        return pdfResponse(aiProcessingService.process(storedMp3));
    }

    private ResponseEntity<byte[]> pdfResponse(byte[] pdf) {
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename("bandi-analysis-result.pdf")
                        .build()
                        .toString())
                .body(pdf);
    }
}
