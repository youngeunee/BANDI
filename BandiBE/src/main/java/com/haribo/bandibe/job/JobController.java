package com.haribo.bandibe.job;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobCreateResponse;
import com.haribo.bandibe.job.dto.JobResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.PresignedDownloadResponse;
import com.haribo.bandibe.job.dto.ScoreResultDownloadResponse;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.job.service.MusicJobService;
import com.haribo.bandibe.score.service.ScoreDownloadHistoryService;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.ResourcePatternResolver;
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
    private final ResourcePatternResolver resourcePatternResolver;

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
        String resultUrl = requireLegacyResultUrl(job);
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
        String resultUrl = requireLegacyResultUrl(job);
        String downloadUrl = s3PresignedFileService.createPresignedGetUrl(resultUrl, fileName, true);

        scoreDownloadHistoryService.saveIfAuthenticated(principal, job, fileName, resultUrl, null);

        return ResponseEntity.ok(new PresignedDownloadResponse(downloadUrl));
    }

    @GetMapping("/{jobId}/results/{resultId}/result-url")
    public ResponseEntity<PresignedDownloadResponse> createScoreResultDownloadUrl(
            @PathVariable Long jobId,
            @PathVariable Long resultId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        ScoreResult scoreResult = musicJobService.getResult(jobId, resultId);
        String downloadUrl = s3PresignedFileService.createPresignedGetUrl(
                scoreResult.getS3Url(),
                scoreResult.getFileName(),
                true
        );

        scoreDownloadHistoryService.saveScoreResultIfAuthenticated(principal, scoreResult);

        return ResponseEntity.ok(new PresignedDownloadResponse(downloadUrl));
    }

    @GetMapping("/{jobId}/results/result-urls")
    public ResponseEntity<List<ScoreResultDownloadResponse>> createScoreResultDownloadUrls(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        List<ScoreResultDownloadResponse> responses = musicJobService.getResults(jobId).stream()
                .map(scoreResult -> {
                    String downloadUrl = s3PresignedFileService.createPresignedGetUrl(
                            scoreResult.getS3Url(),
                            scoreResult.getFileName(),
                            true
                    );
                    scoreDownloadHistoryService.saveScoreResultIfAuthenticated(principal, scoreResult);
                    return new ScoreResultDownloadResponse(
                            scoreResult.getId(),
                            scoreResult.getPartType(),
                            scoreResult.getDisplayName(),
                            scoreResult.getFileName(),
                            downloadUrl
                    );
                })
                .toList();

        return ResponseEntity.ok(responses);
    }

    @GetMapping("/{jobId}/results/{resultId}/thumbnail")
    public ResponseEntity<Void> scoreResultThumbnail(
            @PathVariable Long jobId,
            @PathVariable Long resultId
    ) {
        ScoreResult scoreResult = musicJobService.getResult(jobId, resultId);
        if (scoreResult.getThumbnailUrl() == null) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.NOT_FOUND, "Thumbnail is not available.");
        }
        String thumbnailUrl = s3PresignedFileService.createPresignedGetUrl(
                scoreResult.getThumbnailUrl(),
                scoreResult.getFileName() + ".thumbnail",
                false
        );

        return ResponseEntity.status(HttpStatus.FOUND)
                .location(java.net.URI.create(thumbnailUrl))
                .build();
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

    @PostMapping("/{jobId}/test-results")
    public ResponseEntity<JobResponse> uploadClasspathPdfResults(@PathVariable Long jobId) throws IOException {
        Resource[] pdfResources = resourcePatternResolver.getResources("classpath:/pdf/*.pdf");
        List<ScoreResultRequest> results = Arrays.stream(pdfResources)
                .filter(Resource::exists)
                .sorted(Comparator.comparing(resource -> resource.getFilename() == null ? "" : resource.getFilename()))
                .map(resource -> uploadTestScoreResult(jobId, resource.getFilename()))
                .toList();

        if (results.isEmpty()) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.NOT_FOUND, "No classpath PDFs found.");
        }

        return ResponseEntity.ok(musicJobService.updateStatus(jobId, new JobStatusUpdateRequest(
                com.haribo.bandibe.job.domain.JobStatus.DONE,
                results.get(0).s3Url(),
                results.get(0).thumbnailUrl(),
                null,
                null,
                results
        )));
    }

    private String requireLegacyResultUrl(MusicJob job) {
        if (job.getS3Url() == null || job.getS3Url().isBlank()) {
            throw new org.springframework.web.server.ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Single result PDF is not available. Use score results endpoints."
            );
        }
        return job.getS3Url();
    }

    private ScoreResultRequest uploadTestScoreResult(Long jobId, String resourceFileName) {
        if (resourceFileName == null || !resourceFileName.endsWith(".pdf")) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Invalid test PDF resource.");
        }

        String partType = resourceFileName.substring(0, resourceFileName.length() - ".pdf".length()).toUpperCase();
        String fileName = "bandi-result-" + jobId + "-" + resourceFileName;
        String s3Url = s3PresignedFileService.uploadClasspathResource(
                "pdf/" + resourceFileName,
                "bandi/uploads/scores/" + jobId + "/" + resourceFileName,
                "application/pdf"
        );

        return new ScoreResultRequest(
                partType,
                toDisplayName(partType),
                fileName,
                s3Url,
                null
        );
    }

    private String toDisplayName(String partType) {
        return switch (partType) {
            case "FULL" -> "Full score";
            case "PIANO" -> "Piano";
            case "GUITAR" -> "Guitar";
            case "BASS" -> "Bass";
            case "DRUM" -> "Drum";
            default -> partType;
        };
    }
}
