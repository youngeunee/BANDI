package com.haribo.bandibe.job.service;

import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import com.haribo.bandibe.job.exception.JobException;
import com.haribo.bandibe.job.repository.MusicJobRepository;
import com.haribo.bandibe.job.worker.WorkerJobClient;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MusicJobServiceTest {

    private MusicJobRepository musicJobRepository;
    private WorkerJobClient workerJobClient;
    private MusicJobService musicJobService;

    @BeforeEach
    void setUp() {
        musicJobRepository = mock(MusicJobRepository.class);
        workerJobClient = mock(WorkerJobClient.class);
        musicJobService = new MusicJobService(musicJobRepository, workerJobClient);
    }

    @Test
    void verifyResultPdfAvailableAllowsWorkerDoneJob() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse("1", "https://example.com/music", JobStatus.DONE, "https://example.com/result.mp3", "https://example.com/thumbnail.png", null));

        assertThatCode(() -> musicJobService.verifyResultPdfAvailable(1L)).doesNotThrowAnyException();
    }

    @Test
    void verifyResultPdfAvailableRejectsWorkerPendingJob() {
        MusicJob job = MusicJob.pending("https://example.com/music");
        ReflectionTestUtils.setField(job, "id", 1L);
        when(musicJobRepository.findById(1L)).thenReturn(Optional.of(job));
        when(workerJobClient.getStatus(1L))
                .thenReturn(new WorkerJobStatusResponse("1", "https://example.com/music", JobStatus.DOWNLOADING, null, null, null));

        assertThatThrownBy(() -> musicJobService.verifyResultPdfAvailable(1L))
                .isInstanceOf(JobException.class)
                .hasMessageContaining("not ready");
    }
}
