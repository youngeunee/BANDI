package com.haribo.bandibe.job.service;

import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.JobStatusUpdateRequest;
import com.haribo.bandibe.job.dto.ScoreResultRequest;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.repository.MusicJobRepository;
import com.haribo.bandibe.job.repository.ScoreResultRepository;
import com.haribo.bandibe.job.worker.WorkerJobClient;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MusicJobServiceTest {

    private MusicJobRepository musicJobRepository;
    private ScoreResultRepository scoreResultRepository;
    private WorkerJobClient workerJobClient;
    private MusicJobService musicJobService;

    @BeforeEach
    void setUp() {
        musicJobRepository = mock(MusicJobRepository.class);
        scoreResultRepository = mock(ScoreResultRepository.class);
        workerJobClient = mock(WorkerJobClient.class);
        musicJobService = new MusicJobService(musicJobRepository, scoreResultRepository, workerJobClient);
    }

    @Test
    void verifyResultPdfAvailableAllowsWorkerDoneJob() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse("1", "https://example.com/music", JobStatus.DONE, "https://example.com/result.mp3", "https://example.com/thumbnail.png", null, null));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
    }

    @Test
    void verifyResultPdfAvailableRejectsWorkerPendingJob() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse("1", "https://example.com/music", JobStatus.DOWNLOADING, null, null, null, null));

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
}
