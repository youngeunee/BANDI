package com.haribo.bandibe.job;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobCreateResponse;
import com.haribo.bandibe.job.dto.JobResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.PresignedDownloadResponse;
import com.haribo.bandibe.job.service.MusicJobService;
import com.haribo.bandibe.score.service.ScoreDownloadHistoryService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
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
    private final ScoreDownloadHistoryService scoreDownloadHistoryService;
    private final S3PresignedFileService s3PresignedFileService;

    @PostMapping
    public ResponseEntity<JobCreateResponse> create(@Valid @RequestBody JobCreateRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(musicJobService.create(request));
    }

    @GetMapping("/{jobId}")
    public ResponseEntity<JobResponse> get(@PathVariable Long jobId) {
        return ResponseEntity.ok(musicJobService.get(jobId));
    }

    @GetMapping("/{jobId}/result.pdf")
    public ResponseEntity<Void> downloadResultPdf(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);

        String fileName = "bandi-analysis-result-" + jobId + ".pdf";
        String resultUrl = uploadTestPdf(jobId, fileName);
        String downloadUrl = s3PresignedFileService.createPresignedGetUrl(resultUrl, fileName, true);

        scoreDownloadHistoryService.saveIfAuthenticated(principal, job, fileName, resultUrl, null);

        return ResponseEntity.status(HttpStatus.FOUND)
                .location(java.net.URI.create(downloadUrl))
                .build();
    }

    @GetMapping("/{jobId}/result-url")
    public ResponseEntity<PresignedDownloadResponse> createResultDownloadUrl(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);

        String fileName = "bandi-analysis-result-" + jobId + ".pdf";
        String resultUrl = uploadTestPdf(jobId, fileName);
        String downloadUrl = s3PresignedFileService.createPresignedGetUrl(resultUrl, fileName, true);

        scoreDownloadHistoryService.saveIfAuthenticated(principal, job, fileName, resultUrl, null);

        return ResponseEntity.ok(new PresignedDownloadResponse(downloadUrl));
    }

    @GetMapping("/{jobId}/thumbnail")
    public ResponseEntity<Void> thumbnail(@PathVariable Long jobId) {
        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);
        String thumbnailUrl = s3PresignedFileService.createPresignedGetUrl(
                job.getThumbnailUrl(),
                "bandi-analysis-result-" + jobId + "-thumbnail",
                false
        );

        return ResponseEntity.status(HttpStatus.FOUND)
                .location(java.net.URI.create(thumbnailUrl))
                .build();
    }

    @PatchMapping("/{jobId}/status")
    public ResponseEntity<JobResponse> updateStatus(
            @PathVariable Long jobId,
            @Valid @RequestBody JobStatusUpdateRequest request
    ) {
        return ResponseEntity.ok(musicJobService.updateStatus(jobId, request));
    }

    private String uploadTestPdf(Long jobId, String fileName) {
        return s3PresignedFileService.uploadClasspathResource(
                "pdf/test.pdf",
                "bandi/uploads/scores/" + jobId + "/" + fileName,
                "application/pdf"
        );
    }
}
