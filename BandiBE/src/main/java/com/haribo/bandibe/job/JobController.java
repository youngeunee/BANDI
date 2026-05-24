package com.haribo.bandibe.job;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobCreateResponse;
import com.haribo.bandibe.job.dto.JobLibrarySaveResponse;
import com.haribo.bandibe.job.dto.JobResponse;
import com.haribo.bandibe.job.dto.JobResultDownloadItem;
import com.haribo.bandibe.job.dto.JobResultDownloadsResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.PresignedDownloadResponse;
import com.haribo.bandibe.job.dto.ScoreResultDownloadResponse;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.job.service.MusicJobService;
import com.haribo.bandibe.job.support.JobOutputFileNames;
import com.haribo.bandibe.job.support.JobOutputPdfResolver;
import com.haribo.bandibe.job.support.JobOutputPdfVerifier;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import com.haribo.bandibe.score.service.LibraryScoreSaveService;
import com.haribo.bandibe.score.service.ScoreDownloadHistoryService;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.ResourcePatternResolver;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/jobs")
public class JobController {

    private final MusicJobService musicJobService;
    private final ScoreDownloadHistoryService scoreDownloadHistoryService;
    private final LibraryScoreSaveService libraryScoreSaveService;
    private final S3PresignedFileService s3PresignedFileService;
    private final JobOutputPdfVerifier jobOutputPdfVerifier;
    private final ResourcePatternResolver resourcePatternResolver;

    @PostMapping
    public ResponseEntity<JobCreateResponse> create(
            @Valid @RequestBody JobCreateRequest request,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.status(HttpStatus.CREATED).body(musicJobService.create(request, principal));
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

        String resultUrl = resolvePrimaryResultUrl(job);
        String fileName = resolveResultFileName(jobId, resultUrl);
        String downloadUrl = s3PresignedFileService.resolveGetUrl(resultUrl, fileName, true);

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

        String resultUrl = resolvePrimaryResultUrl(job);
        String fileName = resolveResultFileName(jobId, resultUrl);
        String downloadUrl = s3PresignedFileService.resolveGetUrl(resultUrl, fileName, true);

        return ResponseEntity.ok(new PresignedDownloadResponse(downloadUrl));
    }

    /**
     * 확장·뷰어용 — outputs 키(예: bass_pdf)에 해당하는 PDF 바이트 스트리밍.
     */
    @GetMapping("/{jobId}/outputs/{outputKey}/pdf")
    public ResponseEntity<byte[]> previewOutputPdf(
            @PathVariable Long jobId,
            @PathVariable String outputKey
    ) {
        S3ObjectContent content = musicJobService.loadOutputPdf(jobId, outputKey);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .cacheControl(CacheControl.noStore())
                .body(content.bytes());
    }

    /**
     * 확장·뷰어용 공개 stem 오디오 스트리밍 — 로그인 불필요.
     */
    @GetMapping("/{jobId}/stem-audio")
    public ResponseEntity<byte[]> streamStemAudio(
            @PathVariable Long jobId,
            @RequestParam(required = false) String outputKey,
            @RequestParam(required = false) String partType
    ) {
        S3ObjectContent content = musicJobService.loadStemAudioForJob(jobId, outputKey, partType);
        MediaType mediaType = MediaType.parseMediaType(content.contentType());
        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .cacheControl(CacheControl.noStore())
                .body(content.bytes());
    }

    @GetMapping("/{jobId}/result-downloads")
    public ResponseEntity<JobResultDownloadsResponse> listResultDownloads(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);
        List<JobResultDownloadItem> files = buildResultDownloadItems(jobId, job);

        return ResponseEntity.ok(new JobResultDownloadsResponse(files));
    }

    @GetMapping("/{jobId}/results/{resultId}/result-url")
    public ResponseEntity<PresignedDownloadResponse> createScoreResultDownloadUrl(
            @PathVariable Long jobId,
            @PathVariable Long resultId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        ScoreResult scoreResult = musicJobService.getResult(jobId, resultId);
        requirePdfScoreResult(scoreResult);
        String downloadUrl = s3PresignedFileService.resolveGetUrl(
                scoreResult.getS3Url(),
                scoreResult.getFileName(),
                true
        );

        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);
        scoreDownloadHistoryService.saveScoreResultIfAuthenticated(principal, job, scoreResult);

        return ResponseEntity.ok(new PresignedDownloadResponse(downloadUrl));
    }

    @GetMapping("/{jobId}/results/result-urls")
    public ResponseEntity<List<ScoreResultDownloadResponse>> createScoreResultDownloadUrls(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        MusicJob job = musicJobService.getResultPdfAvailableJob(jobId);
        List<ScoreResultDownloadResponse> responses = musicJobService.getResults(jobId).stream()
                .filter(this::isPdfScoreResult)
                .map(scoreResult -> {
                    String downloadUrl = s3PresignedFileService.resolveGetUrl(
                            scoreResult.getS3Url(),
                            scoreResult.getFileName(),
                            true
                    );
                    scoreDownloadHistoryService.saveScoreResultIfAuthenticated(principal, job, scoreResult);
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

    @PostMapping("/{jobId}/library")
    public ResponseEntity<JobLibrarySaveResponse> saveToLibrary(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        if (principal == null) {
            throw new org.springframework.web.server.ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        MusicJob job = musicJobService.getJobForLibrarySave(jobId);
        musicJobService.ensureScoreResultsFromOutputs(job);
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());

        Set<String> savedOutputKeys = new HashSet<>();
        int saved = 0;
        for (Map.Entry<String, String> entry : outputs.entrySet()) {
            String outputKey = entry.getKey();
            if (!StringUtils.hasText(outputKey) || savedOutputKeys.contains(outputKey.trim())) {
                continue;
            }
            if (!jobOutputPdfVerifier.isPdfDownloadOutput(outputKey, entry.getValue(), outputs)) {
                continue;
            }
            if (libraryScoreSaveService.saveOutputPart(
                    principal,
                    job,
                    outputKey,
                    entry.getValue(),
                    job.getThumbnailUrl()
            )) {
                saved++;
                savedOutputKeys.add(outputKey.trim());
            }
        }
        for (ScoreResult scoreResult : musicJobService.getResults(jobId)) {
            if (!isPdfScoreResult(scoreResult)) {
                continue;
            }
            String outputKey = scoreResult.getOutputKey();
            if (StringUtils.hasText(outputKey) && savedOutputKeys.contains(outputKey.trim())) {
                continue;
            }
            if (libraryScoreSaveService.saveScoreResultPart(principal, job, scoreResult)) {
                saved++;
                if (StringUtils.hasText(outputKey)) {
                    savedOutputKeys.add(outputKey.trim());
                }
            }
        }
        if (saved == 0) {
            String primary = jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(job.getS3Url(), outputs).orElse(null);
            if (StringUtils.hasText(primary) && !isMp3Result(primary)) {
                String fileName = JobOutputFileNames.resolveDownloadFileName(job.getTitle(), "result", primary);
                if (scoreDownloadHistoryService.saveIfAuthenticated(principal, job, fileName, primary, job.getThumbnailUrl())) {
                    saved = 1;
                }
            }
        }

        return ResponseEntity.ok(new JobLibrarySaveResponse(saved));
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

    private List<JobResultDownloadItem> buildResultDownloadItems(Long jobId, MusicJob job) {
        List<JobResultDownloadItem> files = new ArrayList<>();
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());

        if (!outputs.isEmpty()) {
            for (Map.Entry<String, String> entry : outputs.entrySet()) {
                String outputKey = entry.getKey();
                String objectUrl = entry.getValue();
                if (!StringUtils.hasText(objectUrl)) {
                    continue;
                }
                if (!jobOutputPdfVerifier.isPdfDownloadOutput(outputKey, objectUrl, outputs)) {
                    continue;
                }
                String fileName = JobOutputFileNames.resolveDownloadFileName(job.getTitle(), outputKey, objectUrl);
                String downloadUrl = s3PresignedFileService.resolveGetUrl(objectUrl.trim(), fileName, true);
                files.add(new JobResultDownloadItem(outputKey, downloadUrl, fileName));
            }
            return files;
        }

        for (ScoreResult scoreResult : musicJobService.getResults(jobId)) {
            if (!isPdfScoreResult(scoreResult)) {
                continue;
            }
            String itemKey = StringUtils.hasText(scoreResult.getOutputKey())
                    ? scoreResult.getOutputKey().trim()
                    : scoreResult.getPartType();
            String downloadUrl = s3PresignedFileService.resolveGetUrl(
                    scoreResult.getS3Url(),
                    scoreResult.getFileName(),
                    true
            );
            files.add(new JobResultDownloadItem(
                    itemKey,
                    downloadUrl,
                    scoreResult.getFileName()
            ));
        }

        if (files.isEmpty()) {
            jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(job.getS3Url(), outputs).ifPresent(resultUrl -> {
                String fileName = resolveResultFileName(jobId, resultUrl);
                String downloadUrl = s3PresignedFileService.resolveGetUrl(resultUrl, fileName, true);
                files.add(new JobResultDownloadItem("result", downloadUrl, fileName));
            });
        }

        return files;
    }

    private boolean isPdfScoreResult(ScoreResult scoreResult) {
        return jobOutputPdfVerifier.isVerifiedPdfScoreResult(scoreResult);
    }

    private void requirePdfScoreResult(ScoreResult scoreResult) {
        if (!isPdfScoreResult(scoreResult)) {
            throw new org.springframework.web.server.ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "PDF result is not available for this part."
            );
        }
    }

    private String resolvePrimaryResultUrl(MusicJob job) {
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        Optional<String> fromOutputs = jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(job.getS3Url(), outputs);
        if (fromOutputs.isPresent()) {
            return fromOutputs.get();
        }

        for (ScoreResult scoreResult : musicJobService.getResults(job.getId())) {
            if (jobOutputPdfVerifier.isVerifiedPdfScoreResult(scoreResult)) {
                return scoreResult.getS3Url().trim();
            }
        }

        throw new org.springframework.web.server.ResponseStatusException(
                HttpStatus.NOT_FOUND,
                "Single result is not available. Use result-downloads or score results endpoints."
        );
    }

    private String resolveResultFileName(Long jobId, String resultUrl) {
        if (StringUtils.hasText(resultUrl)) {
            String lower = resultUrl.toLowerCase(Locale.ROOT);
            if (lower.contains(".zip")) {
                return "bandi-analysis-result-" + jobId + ".zip";
            }
            if (lower.contains(".musicxml") || lower.contains(".mxl")) {
                return "bandi-analysis-result-" + jobId + ".musicxml";
            }
        }
        return "bandi-analysis-result-" + jobId + ".pdf";
    }

    private boolean isMp3Result(String resultUrl) {
        return resultUrl.toLowerCase(Locale.ROOT).contains(".mp3");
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
                null,
                resourceFileName.substring(0, resourceFileName.length() - ".pdf".length()) + "_pdf"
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
