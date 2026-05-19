package com.haribo.bandibe.job.service;

import com.haribo.bandibe.job.ai.AiJobClient;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.AiJobStatusResponse;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.repository.MusicJobRepository;
import com.haribo.bandibe.job.repository.ScoreResultRepository;
import com.haribo.bandibe.job.worker.WorkerJobClient;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MusicJobServiceTest {

    private MusicJobRepository musicJobRepository;
    private ScoreResultRepository scoreResultRepository;
    private WorkerJobClient workerJobClient;
    private AiJobClient aiJobClient;
    private MusicJobService musicJobService;

    @BeforeEach
    void setUp() {
        musicJobRepository = mock(MusicJobRepository.class);
        scoreResultRepository = mock(ScoreResultRepository.class);
        workerJobClient = mock(WorkerJobClient.class);
        aiJobClient = mock(AiJobClient.class);
        musicJobService = new MusicJobService(musicJobRepository, scoreResultRepository, workerJobClient, aiJobClient);
    }

    @Test
    void verifyResultPdfAvailableAllowsWorkerDoneJobWhenAiDisabled() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(aiJobClient.isEnabled()).thenReturn(false);
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        "https://example.com/result.mp3",
                        "https://example.com/thumbnail.png",
                        null,
                        null
                ));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
        verify(aiJobClient, never()).ensureSubmitted(1L, "https://example.com/result.mp3");
    }

    @Test
    void verifyResultPdfAvailableWaitsForAiDoneWhenAiEnabled() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(aiJobClient.isEnabled()).thenReturn(true);
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3"))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        JobStatus.PROCESSING,
                        "SEPARATING_STEMS",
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
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(aiJobClient.isEnabled()).thenReturn(true);
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3"))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        JobStatus.DONE,
                        "DONE",
                        "https://example.com/full_score.musicxml",
                        null,
                        null
                ));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
        verify(aiJobClient).ensureSubmitted(1L, "https://example.com/result.mp3");
    }

    @Test
    void verifyResultPdfAvailableUsesS3UrlFromAiPostResponse() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(scoreResultRepository.findByMusicJob_IdOrderByIdAsc(1L)).thenReturn(List.of());
        when(aiJobClient.isEnabled()).thenReturn(true);
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DONE,
                        "https://example.com/result.mp3",
                        null,
                        null,
                        null
                ));
        when(aiJobClient.ensureSubmitted(1L, "https://example.com/result.mp3"))
                .thenReturn(new AiJobStatusResponse(
                        "1",
                        "https://example.com/result.mp3",
                        null,
                        null,
                        "https://example.com/result.zip",
                        null,
                        null
                ));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
        verify(aiJobClient, never()).getStatus(1L);
    }

    @Test
    void verifyResultPdfAvailableRejectsWorkerPendingJob() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(aiJobClient.isEnabled()).thenReturn(false);
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse(
                        "1",
                        "https://example.com/music",
                        "Sample Video",
                        JobStatus.DOWNLOADING,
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
        MusicJob job = MusicJob.pending("https://example.com/music");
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
                        "bandi-result-1-piano.pdf",
                        "https://example.com/piano.pdf",
                        "https://example.com/piano.png"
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
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 7L);

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_musicxml", "https://example.com/bass.musicxml");
        outputs.put("drums_musicxml", "https://example.com/drums.musicxml");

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
                        outputs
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
    void syncScoreResultsFromOutputsUpdatesExistingPartWithoutInsert() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 7L);

        ScoreResult existing = ScoreResult.create(
                job,
                "BASS",
                "베이스",
                "old.musicxml",
                "https://example.com/old.musicxml",
                null
        );
        when(scoreResultRepository.findByMusicJob_IdAndPartType(7L, "BASS")).thenReturn(Optional.of(existing));

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_musicxml", "https://example.com/bass.musicxml");

        ReflectionTestUtils.invokeMethod(
                musicJobService,
                "syncScoreResultsFromOutputs",
                job,
                outputs,
                "https://example.com/thumb.png"
        );

        verify(scoreResultRepository, never()).save(any());
        verify(scoreResultRepository, never()).delete(any());
        assertThat(existing.getS3Url()).isEqualTo("https://example.com/bass.musicxml");
    }
}
