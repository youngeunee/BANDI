package com.haribo.bandibe.job;

import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobCreateResponse;
import com.haribo.bandibe.job.dto.JobResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.service.MusicJobService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/jobs")
public class JobController {

    private final MusicJobService musicJobService;

    @PostMapping
    public ResponseEntity<JobCreateResponse> create(@Valid @RequestBody JobCreateRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(musicJobService.create(request));
    }

    @GetMapping("/{jobId}")
    public ResponseEntity<JobResponse> get(@PathVariable Long jobId) {
        return ResponseEntity.ok(musicJobService.get(jobId));
    }

    @GetMapping(value = "/{jobId}/result.pdf", produces = MediaType.APPLICATION_PDF_VALUE)
    public ResponseEntity<Resource> downloadResultPdf(@PathVariable Long jobId) {
        musicJobService.verifyResultPdfAvailable(jobId);

        Resource pdf = new ClassPathResource("pdf/test.pdf");
        if (!pdf.exists()) {
            throw new JobException(HttpStatus.INTERNAL_SERVER_ERROR, "JOB_RESULT_PDF_MISSING", "Result PDF resource is missing.");
        }

        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename("bandi-analysis-result-" + jobId + ".pdf")
                        .build()
                        .toString())
                .body(pdf);
    }

    @PatchMapping("/{jobId}/status")
    public ResponseEntity<JobResponse> updateStatus(
            @PathVariable Long jobId,
            @Valid @RequestBody JobStatusUpdateRequest request
    ) {
        return ResponseEntity.ok(musicJobService.updateStatus(jobId, request));
    }
}
