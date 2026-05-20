package com.haribo.bandibe.job.service;

import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.ai.AiJobClient;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.job.dto.AiJobStatusResponse;
import com.haribo.bandibe.job.dto.JobCreateRequest;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.score.repository.UserDownloadedScoreRepository;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.repository.MusicJobRepository;
import com.haribo.bandibe.job.repository.ScoreResultRepository;
import com.haribo.bandibe.job.support.JobOutputPdfVerifier;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import com.haribo.bandibe.job.worker.WorkerJobClient;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MusicJobServiceTest {

    private MusicJobRepository musicJobRepository;
    private ScoreResultRepository scoreResultRepository;
    private UserDownloadedScoreRepository userDownloadedScoreRepository;
    private WorkerJobClient workerJobClient;
    private AiJobClient aiJobClient;
    private S3PresignedFileService s3PresignedFileService;
    private JobOutputPdfVerifier jobOutputPdfVerifier;
    private MusicJobService musicJobService;

    private static MusicJob pendingJob(String url) {
        return MusicJob.pending(url);
    }

    @BeforeEach
    void setUp() {
        musicJobRepository = mock(MusicJobRepository.class);
        scoreResultRepository = mock(ScoreResultRepository.class);
        userDownloadedScoreRepository = mock(UserDownloadedScoreRepository.class);
        workerJobClient = mock(WorkerJobClient.class);
        aiJobClient = mock(AiJobClient.class);
        s3PresignedFileService = mock(S3PresignedFileService.class);
        jobOutputPdfVerifier = mock(JobOutputPdfVerifier.class);
        when(jobOutputPdfVerifier.isPdfOutputEntry(any(), any())).thenReturn(true);
        when(jobOutputPdfVerifier.isVerifiedPdfScoreResult(any())).thenReturn(true);
        when(jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(any(), any())).thenAnswer(invocation -> Optional.ofNullable(
                JobOutputsCodec.resolvePrimaryResultUrl(invocation.getArgument(0), invocation.getArgument(1))
        ));
        musicJobService = new MusicJobService(
                musicJobRepository,
                scoreResultRepository,
                userDownloadedScoreRepository,
                workerJobClient,
                aiJobClient,
                s3PresignedFileService,
                jobOutputPdfVerifier
        );
    }

    @Test
    void createReusesCompletedJobWithoutWorkerSubmit() {
        String url = "https://www.youtube.com/watch?v=reuseVid";
        MusicJob existing = pendingJob(url);
        ReflectionTestUtils.setField(existing, "id", 10L);
        ReflectionTestUtils.setField(existing, "status", JobStatus.DONE);
        ReflectionTestUtils.setField(existing, "outputsJson", "{\"bass_pdf\":\"https://cdn.example/bass.pdf\"}");

        when(musicJobRepository.findByStatusAndYoutubeVideoId(eq(JobStatus.DONE), eq("reuseVid"), any(Pageable.class)))
                .thenReturn(List.of(existing));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(10L)).thenReturn(List.of());
        when(jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(any(), any()))
                .thenReturn(Optional.of("https://cdn.example/bass.pdf"));

        var response = musicJobService.create(new JobCreateRequest(url, "Title"), null);

        assertThat(response.jobId()).isEqualTo(10L);
        assertThat(response.reused()).isTrue();
        assertThat(response.status()).isEqualTo(JobStatus.DONE);
        assertThat(response.skipLibrarySave()).isFalse();
        verify(musicJobRepository, never()).save(any());
        verify(workerJobClient, never()).submit(any(), any(), any());
    }

    @Test
    void createReusedSkipsLibraryWhenUserAlreadyHasSource() {
        String url = "https://www.youtube.com/watch?v=ownedVid";
        MusicJob existing = pendingJob(url);
        ReflectionTestUtils.setField(existing, "id", 20L);
        ReflectionTestUtils.setField(existing, "status", JobStatus.DONE);
        ReflectionTestUtils.setField(existing, "outputsJson", "{\"full_score_pdf\":\"https://cdn.example/full.pdf\"}");

        User user = mock(User.class);
        when(user.getId()).thenReturn(7L);
        UserPrincipal principal = new UserPrincipal(user);

        when(musicJobRepository.findByStatusAndYoutubeVideoId(eq(JobStatus.DONE), eq("ownedVid"), any(Pageable.class)))
                .thenReturn(List.of(existing));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(20L)).thenReturn(List.of());
        when(userDownloadedScoreRepository.existsByUser_IdAndYoutubeVideoId(7L, "ownedVid")).thenReturn(true);
        when(jobOutputPdfVerifier.resolveVerifiedPrimaryPdfUrl(any(), any()))
                .thenReturn(Optional.of("https://cdn.example/full.pdf"));

        var response = musicJobService.create(new JobCreateRequest(url, null), principal);

        assertThat(response.jobId()).isEqualTo(20L);
        assertThat(response.reused()).isTrue();
        assertThat(response.skipLibrarySave()).isTrue();
        verify(musicJobRepository, never()).save(any());
        verify(workerJobClient, never()).submit(any(), any(), any());
    }

    @Test
    void verifyResultPdfAvailableWaitsForAiDone() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        null,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3", null))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        JobStatus.PROCESSING,
                        "SEPARATING_STEMS",
                        null,
                        null,
                        null,
                        null
                ));

        assertThatThrownBy(() -> musicJobService.verifyResultPdfAvailable(1L))
                .isInstanceOf(JobException.class)
                .hasMessageContaining("not ready");
    }

    @Test
    void verifyResultPdfAvailableAllowsAiDoneJob() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        null,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3", null))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        JobStatus.DONE,
                        "DONE",
                        "https://example.com/full_score.pdf",
                        null,
                        null,
                        null
                ));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
        verify(aiJobClient).ensureSubmitted(1L, "https://example.com/result.mp3", null);
    }

    @Test
    void verifyResultPdfAvailableUsesS3UrlFromAiPostResponse() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        null,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3", null))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        JobStatus.DONE,
                        "DONE",
                        "https://example.com/full_score.pdf",
                        null,
                        null,
                        null
                ));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
        verify(aiJobClient).ensureSubmitted(1L, "https://example.com/result.mp3", null);
    }

    @Test
    void verifyResultPdfAvailableRejectsWorkerPendingJob() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DOWNLOADING,
                        "FETCHING_SOURCE_MP3",
                        null,
                        null,
                        null,
                        null
                ));

        assertThatThrownBy(() -> musicJobService.verifyResultPdfAvailable(1L))
                .isInstanceOf(JobException.class)
                .hasMessageContaining("not ready");
    }

    @Test
    void updateStatusSavesScoreResults() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());

        musicJobService.updateStatus(1L, new JobStatusUpdateRequest(
                JobStatus.DONE,
                null,
                null,
                120L,
                null,
                List.of(new ScoreResultRequest(
                        "PIANO",
                        "Piano",
                        "My_Song_piano.pdf",
                        "https://example.com/piano.pdf",
                        "https://example.com/piano.png",
                        "piano_pdf"
                ))
        ));

        ArgumentCaptor<ScoreResult> captor = ArgumentCaptor.forClass(ScoreResult.class);
        verify(scoreResultRepository).deleteByMusicJob_Id(1L);
        verify(scoreResultRepository).save(captor.capture());
        assertThat(captor.getValue().getPartType()).isEqualTo("PIANO");
        assertThat(captor.getValue().getS3Url()).isEqualTo("https://example.com/piano.pdf");
    }

    @Test
    void applyAiStatusSyncsOutputsToScoreResultsOnDone() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 7L);

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://example.com/My_Song_bass.pdf");
        outputs.put("drums_pdf", "https://example.com/My_Song_drums.pdf");

        ReflectionTestUtils.invokeMethod(
                musicJobService,
                "applyAiStatus",
                job,
                new AiJobStatusResponse(
                        "7",
                        "https://example.com/result.mp3",
                        JobStatus.DONE,
                        "DONE",
                        null,
                        null,
                        outputs,
                        null
                ),
                "https://example.com/thumb.png",
                "Sample Video"
        );

        ArgumentCaptor<ScoreResult> captor = ArgumentCaptor.forClass(ScoreResult.class);
        verify(scoreResultRepository, org.mockito.Mockito.times(2)).save(captor.capture());
        assertThat(captor.getAllValues()).extracting(ScoreResult::getPartType)
                .containsExactlyInAnyOrder("BASS", "DRUMS");
        assertThat(job.getStatus()).isEqualTo(JobStatus.DONE);
    }

    @Test
    void applyAiStatusMergesStemUrlsIntoOutputsJson() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 7L);

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://example.com/My_Song_bass.pdf");
        Map<String, String> stemUrls = new LinkedHashMap<>();
        stemUrls.put("bass", "https://example.com/stems/bass.wav");
        stemUrls.put("drums", "https://example.com/stems/drums.wav");

        ReflectionTestUtils.invokeMethod(
                musicJobService,
                "applyAiStatus",
                job,
                new AiJobStatusResponse(
                        "7",
                        "https://example.com/result.mp3",
                        JobStatus.DONE,
                        "DONE",
                        "https://example.com/My_Song_full_score.pdf",
                        null,
                        outputs,
                        stemUrls
                ),
                "https://example.com/thumb.png",
                "Sample Video"
        );

        Map<String, String> stored = JobOutputsCodec.deserialize(job.getOutputsJson());
        assertThat(stored.get("bass_pdf")).isEqualTo("https://example.com/My_Song_bass.pdf");
        assertThat(stored.get("stem_bass")).isEqualTo("https://example.com/stems/bass.wav");
        assertThat(stored.get("stem_drums")).isEqualTo("https://example.com/stems/drums.wav");
        verify(scoreResultRepository).save(any());
    }

    @Test
    void syncScoreResultsFromOutputsUpdatesExistingPartWithoutInsert() {
        MusicJob job = pendingJob("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 7L);

        ScoreResult existing = ScoreResult.create(
                job,
                "BASS",
                "베이스",
                "My_Song_bass.pdf",
                "https://example.com/My_Song_bass.pdf",
                (String) null,
                "bass_pdf"
        );
        when(scoreResultRepository.findByMusicJob_IdAndPartType(7L, "BASS")).thenReturn(Optional.of(existing));

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://example.com/My_Song_bass.pdf");

        ReflectionTestUtils.invokeMethod(
                musicJobService,
                "syncScoreResultsFromOutputs",
                job,
                outputs,
                "https://example.com/thumb.png"
        );

        verify(scoreResultRepository, never()).save(any());
        verify(scoreResultRepository, never()).delete(any());
        assertThat(existing.getS3Url()).isEqualTo("https://example.com/My_Song_bass.pdf");
        assertThat(existing.getOutputKey()).isEqualTo("bass_pdf");
    }
}
