package com.haribo.bandibe.job.service;

import com.haribo.bandibe.job.ai.AiJobClient;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.AiJobStatusResponse;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobCreateResponse;
import com.haribo.bandibe.job.dto.JobResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.repository.MusicJobRepository;
import com.haribo.bandibe.job.repository.ScoreResultRepository;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.support.JobOutputFileNames;
import com.haribo.bandibe.job.support.JobOutputPdfResolver;
import com.haribo.bandibe.job.support.JobOutputPdfVerifier;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import com.haribo.bandibe.job.support.JobOutputsScoreResultSync;
import com.haribo.bandibe.job.support.JobSourceKeyResolver;
import com.haribo.bandibe.job.support.StemOutputKeyResolver;
import com.haribo.bandibe.score.repository.UserDownloadedScoreRepository;
import com.haribo.bandibe.job.worker.WorkerJobClient;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.domain.PageRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;

@RequiredArgsConstructor
@Service
public class MusicJobService {

    private static final List<String> PIPELINE_STAGE_ORDER = List.of(
            "QUEUED",
            "STARTED",
            "FETCHING_SOURCE_MP3",
            "SEPARATING_STEMS",
            "ANALYZING_RHYTHM",
            "TRANSCRIBING_PARTS",
            "QUANTIZING_PARTS_TO_GRID",
            "BUILDING_ARRANGEMENT_INPUT",
            "GENERATING_PIANO",
            "EXPORTING_SCORES",
            "FINALIZING",
            "UPLOADING_RESULT",
            "DONE"
    );

    private final MusicJobRepository musicJobRepository;
    private final ScoreResultRepository scoreResultRepository;
    private final UserDownloadedScoreRepository userDownloadedScoreRepository;
    private final WorkerJobClient workerJobClient;
    private final AiJobClient aiJobClient;
    private final S3PresignedFileService s3PresignedFileService;
    private final JobOutputPdfVerifier jobOutputPdfVerifier;

    @Transactional
    public JobCreateResponse create(JobCreateRequest request, UserPrincipal principal) {
        String url = JobSourceKeyResolver.normalizeJobUrl(normalizeUrl(request.url()));
        validateHttpUrl(url, "INVALID_JOB_URL", "Only valid HTTP/HTTPS music URLs are allowed.");

        String title = normalizeNullable(request.title());

        Optional<MusicJob> reusable = findReusableCompletedJob(url);
        if (reusable.isPresent()) {
            MusicJob existing = reusable.get();
            boolean skipLibrary = userAlreadyHasSource(principal, url);
            return new JobCreateResponse(existing.getId(), true, skipLibrary, JobStatus.DONE);
        }

        MusicJob job = title != null ? MusicJob.pending(url, title) : MusicJob.pending(url);
        musicJobRepository.save(job);
        submitToWorkerAfterCommit(job.getId(), url, title);

        return new JobCreateResponse(job.getId(), false, false, JobStatus.PENDING);
    }

    private Optional<MusicJob> findReusableCompletedJob(String normalizedUrl) {
        if (!StringUtils.hasText(normalizedUrl)) {
            return Optional.empty();
        }
        String lookupKey = JobSourceKeyResolver.resolveSourceKey(normalizedUrl);
        String videoId = JobSourceKeyResolver.extractYoutubeVideoId(normalizedUrl);
        if (StringUtils.hasText(videoId)) {
            Optional<MusicJob> byVideo = musicJobRepository
                    .findByStatusAndYoutubeVideoId(JobStatus.DONE, videoId, PageRequest.of(0, 50))
                    .stream()
                    .filter(candidate -> lookupKey.equals(JobSourceKeyResolver.resolveSourceKey(candidate.getUrl())))
                    .filter(this::hasReusableScoreOutputs)
                    .findFirst();
            if (byVideo.isPresent()) {
                return byVideo;
            }
        }
        Optional<MusicJob> byExactUrl = musicJobRepository
                .findFirstByStatusAndUrlOrderByUpdatedAtDesc(JobStatus.DONE, normalizedUrl)
                .filter(this::hasReusableScoreOutputs);
        if (byExactUrl.isPresent()) {
            return byExactUrl;
        }
        return musicJobRepository.findTop100ByStatusOrderByUpdatedAtDesc(JobStatus.DONE).stream()
                .filter(candidate -> lookupKey.equals(JobSourceKeyResolver.resolveSourceKey(candidate.getUrl())))
                .filter(this::hasReusableScoreOutputs)
                .findFirst();
    }

    private boolean hasReusableScoreOutputs(MusicJob job) {
        if (job.getStatus() != JobStatus.DONE) {
            return false;
        }
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        if (jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(job.getS3Url(), outputs).isPresent()) {
            return true;
        }
        return scoreResultRepository.findByMusicJob_IdOrderByIdAsc(job.getId()).stream()
                .anyMatch(jobOutputPdfVerifier::isVerifiedPdfScoreResult);
    }

    private boolean userAlreadyHasSource(UserPrincipal principal, String normalizedUrl) {
        if (principal == null || !StringUtils.hasText(normalizedUrl)) {
            return false;
        }
        Long userId = principal.getId();
        String videoId = JobSourceKeyResolver.extractYoutubeVideoId(normalizedUrl);
        if (StringUtils.hasText(videoId)) {
            return userDownloadedScoreRepository.existsByUser_IdAndYoutubeVideoId(userId, videoId);
        }
        return userDownloadedScoreRepository.existsByUser_IdAndSourceUrlOrJobUrl(userId, normalizedUrl);
    }

    @Transactional
    public JobResponse get(Long jobId) {
        MusicJob job = findJob(jobId);
        synchronizeWorkerStatus(job, false);
        refreshStemOutputsIfMissing(job);
        return JobResponse.from(
                job,
                scoreResultRepository.findByMusicJob_IdOrderByIdAsc(job.getId()),
                resolvePipelineStage(job)
        );
    }

    /**
     * library·뷰어·다운로드 전에 stem URL을 outputs_json에 병합합니다.
     * AI 폴링 응답에 stemUrls가 없어도 기존 stem_*는 유지합니다.
     */
    @Transactional
    public void mergeStemOutputsFromAiIfMissing(MusicJob job) {
        refreshStemOutputsIfMissing(job);
    }

    /** 완료 job에 stem URL이 비어 있으면 AI 상태에서 한 번 더 병합합니다 (배포·구버전 데이터 복구). */
    private void refreshStemOutputsIfMissing(MusicJob job) {
        if (job.getStatus() != JobStatus.DONE) {
            return;
        }
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        if (JobOutputsCodec.hasStemOutputKeys(outputs)) {
            return;
        }
        try {
            AiJobStatusResponse aiStatus = aiJobClient.getStatus(job.getId());
            if (aiStatus == null) {
                return;
            }
            Map<String, String> merged = JobOutputsCodec.mergeJobOutputs(
                    outputs,
                    aiStatus.outputs(),
                    aiStatus.stemUrls()
            );
            if (!JobOutputsCodec.hasStemOutputKeys(merged)) {
                return;
            }
            job.updateOutputs(JobOutputsCodec.serialize(merged));
        } catch (JobException ignored) {
            // AI 미연결·만료 job — stem 없음 유지
        }
    }

    @Transactional
    public void verifyResultPdfAvailable(Long jobId) {
        getResultPdfAvailableJob(jobId);
    }

    /**
     * 완료된 job을 library 저장용으로 조회합니다. GET /jobs 와 같이 worker 동기화는 best-effort(false)입니다.
     */
    @Transactional
    public MusicJob getJobForLibrarySave(Long jobId) {
        MusicJob job = findJob(jobId);
        synchronizeWorkerStatus(job, false);
        mergeStemOutputsFromAiIfMissing(job);
        if (job.getStatus() != JobStatus.DONE) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result PDF is not ready.");
        }
        if (!StringUtils.hasText(job.getS3Url())
                && !JobOutputsCodec.hasOutputs(job.getOutputsJson())
                && scoreResultRepository.findByMusicJob_IdOrderByIdAsc(jobId).isEmpty()) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result URL is not ready.");
        }
        return job;
    }

    @Transactional
    public MusicJob getResultPdfAvailableJob(Long jobId) {
        MusicJob job = findJob(jobId);
        synchronizeWorkerStatus(job, true);
        mergeStemOutputsFromAiIfMissing(job);
        if (job.getStatus() != JobStatus.DONE) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result is not ready.");
        }
        if (!StringUtils.hasText(job.getS3Url())
                && !JobOutputsCodec.hasOutputs(job.getOutputsJson())
                && scoreResultRepository.findByMusicJob_IdOrderByIdAsc(jobId).isEmpty()) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result URL is not ready.");
        }
        return job;
    }

    @Transactional
    public JobResponse updateStatus(Long jobId, JobStatusUpdateRequest request) {
        MusicJob job = findJob(jobId);
        validateStatusPayload(request);

        job.updateStatus(
                request.status(),
                normalizeNullable(request.s3Url()),
                normalizeNullable(request.thumbnailUrl()),
                request.duration(),
                normalizeNullable(request.errorMessage()),
                null
        );

        replaceScoreResults(job, request.results());

        return JobResponse.from(
                job,
                scoreResultRepository.findByMusicJob_IdOrderByIdAsc(job.getId()),
                resolvePipelineStage(job)
        );
    }

    @Transactional(readOnly = true)
    public ScoreResult getResult(Long jobId, Long resultId) {
        MusicJob job = findJob(jobId);
        if (job.getStatus() != JobStatus.DONE) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result PDF is not ready.");
        }
        return scoreResultRepository.findByIdAndMusicJob_Id(resultId, jobId)
                .orElseThrow(() -> new JobException(HttpStatus.NOT_FOUND, "SCORE_RESULT_NOT_FOUND", "Score result not found."));
    }

    @Transactional(readOnly = true)
    public List<ScoreResult> getResults(Long jobId) {
        MusicJob job = findJob(jobId);
        if (job.getStatus() != JobStatus.DONE) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result PDF is not ready.");
        }
        return scoreResultRepository.findByMusicJob_IdOrderByIdAsc(jobId);
    }

    /**
     * AI outputs(JSON)만 있고 score_results 행이 아직 없을 때 library·다운로드 전에 동기화합니다.
     */
    @Transactional
    public void ensureScoreResultsFromOutputs(MusicJob job) {
        if (job.getStatus() != JobStatus.DONE) {
            return;
        }
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        if (outputs.isEmpty()) {
            return;
        }
        syncScoreResultsFromOutputs(job, outputs, job.getThumbnailUrl());
    }

    @Transactional(readOnly = true)
    public S3ObjectContent loadOutputPdf(Long jobId, String outputKey) {
        MusicJob job = getResultPdfAvailableJob(jobId);
        String normalizedKey = normalizeRequired(outputKey, "INVALID_OUTPUT_KEY", "outputKey is required.");
        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        String pdfObjectUrl = JobOutputPdfResolver.resolvePdfUrlByOutputKey(outputs, normalizedKey);
        if (!StringUtils.hasText(pdfObjectUrl)) {
            throw new JobException(HttpStatus.NOT_FOUND, "JOB_OUTPUT_PDF_NOT_FOUND", "PDF output is not available for this instrument.");
        }
        S3ObjectContent content = s3PresignedFileService.fetchObject(pdfObjectUrl);
        if (!JobOutputPdfResolver.isPdfBytes(content.bytes())) {
            throw new JobException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "JOB_OUTPUT_NOT_PDF", "Output file is not a PDF.");
        }
        return new S3ObjectContent(content.bytes(), MediaType.APPLICATION_PDF_VALUE);
    }

    /**
     * 악보 뷰어 stem 재생 — job {@code outputs}의 {@code stem_*} WAV/MP3를 S3에서 읽어 스트리밍합니다.
     */
    @Transactional(readOnly = true)
    public S3ObjectContent loadStemAudioForJob(Long jobId, String outputKey, String partType) {
        MusicJob job = findJob(jobId);
        synchronizeWorkerStatus(job, false);
        mergeStemOutputsFromAiIfMissing(job);
        if (job.getStatus() != JobStatus.DONE) {
            throw new JobException(HttpStatus.CONFLICT, "JOB_RESULT_NOT_READY", "Job result is not ready.");
        }

        Map<String, String> outputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        String stemUrl = StemOutputKeyResolver.pickStemUrl(
                outputs,
                StemOutputKeyResolver.resolveCandidates(outputKey, partType)
        );
        if (!StringUtils.hasText(stemUrl)) {
            throw new JobException(HttpStatus.NOT_FOUND, "STEM_AUDIO_NOT_FOUND", "Stem audio not found for this score part");
        }

        S3ObjectContent content = s3PresignedFileService.fetchObject(stemUrl);
        String contentType = StemOutputKeyResolver.resolveStemContentType(stemUrl, content.contentType());
        return new S3ObjectContent(content.bytes(), contentType);
    }

    private MusicJob findJob(Long jobId) {
        return musicJobRepository.findById(jobId)
                .orElseThrow(() -> new JobException(HttpStatus.NOT_FOUND, "JOB_NOT_FOUND", "Job not found."));
    }

    private void synchronizeWorkerStatus(MusicJob job, boolean required) {
        try {
            WorkerJobStatusResponse workerStatus = workerJobClient.getStatus(job.getId());
            if (workerStatus == null || workerStatus.status() == null) {
                return;
            }

            reconcileWithAiPipeline(job, workerStatus);
        } catch (JobException exception) {
            if (required) {
                throw exception;
            }
        }
    }

    private void reconcileWithAiPipeline(MusicJob job, WorkerJobStatusResponse workerStatus) {
        JobStatus workerState = workerStatus.status();
        String thumbnailUrl = normalizeNullable(workerStatus.thumbnailUrl());
        String workerError = normalizeNullable(workerStatus.errorMessage());
        String videoTitle = normalizeNullable(workerStatus.title());

        if (workerState == JobStatus.FAILED) {
            job.updateStatus(JobStatus.FAILED, null, thumbnailUrl, job.getDuration(), workerError, videoTitle);
            return;
        }

        if (workerState != JobStatus.DONE) {
            job.updateStatus(workerState, null, thumbnailUrl, job.getDuration(), workerError, videoTitle);
            return;
        }

        String mp3Url = normalizeNullable(workerStatus.s3Url());
        if (mp3Url == null) {
            throw new JobException(HttpStatus.BAD_GATEWAY, "WORKER_RESULT_REQUIRED", "Worker completed without an MP3 result URL.");
        }

        AiJobStatusResponse aiStatus = aiJobClient.ensureSubmitted(job.getId(), mp3Url, job.getTitle());
        if (aiStatus == null || (aiStatus.status() == null && !StringUtils.hasText(aiStatus.s3Url()) && !hasAiOutputs(aiStatus))) {
            aiStatus = aiJobClient.getStatus(job.getId());
        }
        applyAiStatus(job, aiStatus, thumbnailUrl, videoTitle);
    }

    private boolean hasAiOutputs(AiJobStatusResponse aiStatus) {
        return aiStatus != null && aiStatus.outputs() != null && !aiStatus.outputs().isEmpty();
    }

    private void applyAiStatus(
            MusicJob job,
            AiJobStatusResponse aiStatus,
            String thumbnailUrl,
            String videoTitle
    ) {
        if (aiStatus == null) {
            job.updateStatus(JobStatus.PROCESSING, null, thumbnailUrl, job.getDuration(), null, videoTitle);
            return;
        }

        Map<String, String> outputs = aiStatus.outputs() == null ? Map.of() : aiStatus.outputs();
        Map<String, String> existingOutputs = JobOutputsCodec.deserialize(job.getOutputsJson());
        Map<String, String> storedOutputs = JobOutputsCodec.mergeJobOutputs(
                existingOutputs,
                outputs,
                aiStatus.stemUrls()
        );
        String outputsJson = JobOutputsCodec.serialize(storedOutputs);
        String resultUrl = JobOutputsCodec.resolvePrimaryResultUrl(aiStatus.s3Url(), outputs);
        JobStatus aiState = aiStatus.status();
        if (aiState == null && (resultUrl != null || StringUtils.hasText(outputsJson))) {
            aiState = JobStatus.DONE;
        }
        if (aiState == null) {
            job.updateStatus(JobStatus.PROCESSING, null, thumbnailUrl, job.getDuration(), null, videoTitle);
            return;
        }

        if (aiState == JobStatus.DONE) {
            if (resultUrl == null && !StringUtils.hasText(outputsJson)) {
                throw new JobException(HttpStatus.BAD_GATEWAY, "AI_RESULT_REQUIRED", "AI completed without a result URL.");
            }
            job.updateStatus(JobStatus.DONE, resultUrl, thumbnailUrl, job.getDuration(), null, videoTitle);
            job.updateOutputs(outputsJson);
            syncScoreResultsFromOutputs(job, storedOutputs, thumbnailUrl);
            return;
        }

        if (aiState == JobStatus.FAILED) {
            job.updateStatus(
                    JobStatus.FAILED,
                    null,
                    thumbnailUrl,
                    job.getDuration(),
                    normalizeNullable(aiStatus.errorMessage()),
                    videoTitle
            );
            return;
        }

        job.updateStatus(JobStatus.PROCESSING, null, thumbnailUrl, job.getDuration(), null, videoTitle);
    }

    private String resolvePipelineStage(MusicJob job) {
        if (job.getStatus() == JobStatus.DONE) {
            return "DONE";
        }
        if (job.getStatus() == JobStatus.FAILED) {
            return "FAILED";
        }
        String aiStage = null;
        String workerStage = null;
        try {
            AiJobStatusResponse aiStatus = aiJobClient.getStatus(job.getId());
            if (aiStatus != null && StringUtils.hasText(aiStatus.stage())) {
                aiStage = aiStatus.stage().trim();
            }
        } catch (JobException ignored) {
            // AI 미연결·미제출 job
        }
        try {
            WorkerJobStatusResponse workerStatus = workerJobClient.getStatus(job.getId());
            if (workerStatus != null && StringUtils.hasText(workerStatus.stage())) {
                workerStage = workerStatus.stage().trim();
            }
        } catch (JobException ignored) {
            // worker 미연결
        }
        String fallback = switch (job.getStatus()) {
            case PENDING -> "QUEUED";
            case DOWNLOADING -> "FETCHING_SOURCE_MP3";
            case PROCESSING -> "STARTED";
            default -> null;
        };
        return latestPipelineStage(job.getStatus(), aiStage, workerStage, fallback);
    }

    private int pipelineStageRank(String stage) {
        if (!StringUtils.hasText(stage)) {
            return -1;
        }
        String normalized = stage.trim().toUpperCase(Locale.ROOT);
        return PIPELINE_STAGE_ORDER.indexOf(normalized);
    }

    /** AI·worker 중 더 진행된 단계만 반환 — worker stage=DONE 은 job 완료 전에는 무시 */
    private String latestPipelineStage(JobStatus jobStatus, String... candidates) {
        String best = null;
        int bestRank = -1;
        for (String candidate : candidates) {
            if (!StringUtils.hasText(candidate)) {
                continue;
            }
            String normalized = candidate.trim().toUpperCase(Locale.ROOT);
            if ("DONE".equals(normalized) && jobStatus != JobStatus.DONE) {
                continue;
            }
            if ("FAILED".equals(normalized) && jobStatus != JobStatus.FAILED) {
                continue;
            }
            int rank = pipelineStageRank(normalized);
            if (rank > bestRank) {
                bestRank = rank;
                best = normalized;
            }
        }
        return best;
    }

    private void submitToWorkerAfterCommit(Long jobId, String url, String title) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            workerJobClient.submit(jobId, url, title);
            return;
        }

        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                workerJobClient.submit(jobId, url, title);
            }
        });
    }

    private void validateStatusPayload(JobStatusUpdateRequest request) {
        String s3Url = normalizeNullable(request.s3Url());
        String thumbnailUrl = normalizeNullable(request.thumbnailUrl());
        List<ScoreResultRequest> results = request.results() == null ? List.of() : request.results();

        if (request.status() == JobStatus.DONE) {
            if (s3Url == null && results.isEmpty()) {
                throw new JobException(HttpStatus.BAD_REQUEST, "JOB_RESULT_REQUIRED", "s3Url or results are required when status is DONE.");
            }
            if (s3Url != null) {
                validateHttpUrl(s3Url, "INVALID_S3_URL", "s3Url must be a valid HTTP/HTTPS URL.");
            }
        }
        if (thumbnailUrl != null) {
            validateHttpUrl(thumbnailUrl, "INVALID_THUMBNAIL_URL", "thumbnailUrl must be a valid HTTP/HTTPS URL.");
        }
        for (ScoreResultRequest result : results) {
            validateScoreResult(result);
        }
    }

    private void replaceScoreResults(MusicJob job, List<ScoreResultRequest> results) {
        if (results == null) {
            return;
        }

        scoreResultRepository.deleteByMusicJob_Id(job.getId());
        results.stream()
                .peek(this::validateScoreResult)
                .map(result -> ScoreResult.create(
                        job,
                        normalizeNullable(result.partType()),
                        normalizeNullable(result.displayName()),
                        normalizeNullable(result.fileName()),
                        normalizeNullable(result.s3Url()),
                        normalizeNullable(result.thumbnailUrl()),
                        normalizeNullable(result.outputKey())
                ))
                .forEach(scoreResultRepository::save);
    }

    private void syncScoreResultsFromOutputs(MusicJob job, Map<String, String> outputs, String thumbnailUrl) {
        if (outputs == null || outputs.isEmpty()) {
            return;
        }

        List<ScoreResultRequest> requests = JobOutputsScoreResultSync.toScoreResultRequests(
                job.getId(),
                job.getTitle(),
                outputs,
                thumbnailUrl
        );
        for (ScoreResultRequest request : requests) {
            if (!jobOutputPdfVerifier.isPdfOutputEntry(request.outputKey(), request.s3Url())) {
                continue;
            }
            upsertScoreResult(job, request);
        }
    }

    private void upsertScoreResult(MusicJob job, ScoreResultRequest request) {
        validateScoreResult(request);
        String partType = normalizeRequired(request.partType(), "INVALID_SCORE_RESULT", "partType is required.")
                .toUpperCase(Locale.ROOT);
        String displayName = normalizeRequired(request.displayName(), "INVALID_SCORE_RESULT", "displayName is required.");
        String fileName = normalizeRequired(request.fileName(), "INVALID_SCORE_RESULT", "fileName is required.");
        String s3Url = normalizeRequired(request.s3Url(), "INVALID_SCORE_RESULT", "s3Url is required.");
        String thumbnailUrl = normalizeNullable(request.thumbnailUrl());
        String outputKey = normalizeNullable(request.outputKey());

        scoreResultRepository.findByMusicJob_IdAndPartType(job.getId(), partType).ifPresentOrElse(
                existing -> existing.updateFrom(displayName, fileName, s3Url, thumbnailUrl, outputKey),
                () -> {
                    try {
                        scoreResultRepository.save(ScoreResult.create(
                                job,
                                partType,
                                displayName,
                                fileName,
                                s3Url,
                                thumbnailUrl,
                                outputKey
                        ));
                    } catch (DataIntegrityViolationException ignored) {
                        scoreResultRepository.findByMusicJob_IdAndPartType(job.getId(), partType)
                                .ifPresent(existing -> existing.updateFrom(displayName, fileName, s3Url, thumbnailUrl, outputKey));
                    }
                }
        );
    }

    private void validateScoreResult(ScoreResultRequest result) {
        if (result == null) {
            throw new JobException(HttpStatus.BAD_REQUEST, "INVALID_SCORE_RESULT", "score result must not be null.");
        }
        normalizeRequired(result.partType(), "INVALID_SCORE_RESULT", "partType is required.");
        normalizeRequired(result.displayName(), "INVALID_SCORE_RESULT", "displayName is required.");
        normalizeRequired(result.fileName(), "INVALID_SCORE_RESULT", "fileName is required.");
        String resultS3Url = normalizeRequired(result.s3Url(), "INVALID_SCORE_RESULT", "s3Url is required.");
        validateHttpUrl(resultS3Url, "INVALID_SCORE_RESULT_S3_URL", "score result s3Url must be a valid HTTP/HTTPS URL.");
        String resultThumbnailUrl = normalizeNullable(result.thumbnailUrl());
        if (resultThumbnailUrl != null) {
            validateHttpUrl(resultThumbnailUrl, "INVALID_SCORE_RESULT_THUMBNAIL_URL", "score result thumbnailUrl must be a valid HTTP/HTTPS URL.");
        }
    }

    private String normalizeUrl(String url) {
        return url == null ? null : url.trim();
    }

    private String normalizeNullable(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim();
    }

    private String normalizeRequired(String value, String code, String message) {
        String normalized = normalizeNullable(value);
        if (normalized == null) {
            throw new JobException(HttpStatus.BAD_REQUEST, code, message);
        }
        return normalized;
    }

    private void validateHttpUrl(String url, String code, String message) {
        if (url == null || url.isBlank()) {
            throw new JobException(HttpStatus.BAD_REQUEST, code, message);
        }

        try {
            URI uri = new URI(url);
            String scheme = uri.getScheme();
            if (!("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) || uri.getHost() == null) {
                throw new JobException(HttpStatus.BAD_REQUEST, code, message);
            }
        } catch (URISyntaxException exception) {
            throw new JobException(HttpStatus.BAD_REQUEST, code, message);
        }
    }
}
