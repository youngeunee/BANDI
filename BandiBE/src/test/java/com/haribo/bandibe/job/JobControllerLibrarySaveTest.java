package com.haribo.bandibe.job;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.dto.JobLibrarySaveResponse;
import com.haribo.bandibe.job.service.MusicJobService;
import com.haribo.bandibe.job.support.JobOutputPdfVerifier;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import com.haribo.bandibe.score.service.LibraryScoreSaveService;
import com.haribo.bandibe.score.service.ScoreDownloadHistoryService;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.core.io.support.ResourcePatternResolver;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

@ExtendWith(MockitoExtension.class)
class JobControllerLibrarySaveTest {

    @Mock
    private MusicJobService musicJobService;
    @Mock
    private S3PresignedFileService s3PresignedFileService;
    @Mock
    private ScoreDownloadHistoryService scoreDownloadHistoryService;
    @Mock
    private LibraryScoreSaveService libraryScoreSaveService;
    @Mock
    private ResourcePatternResolver resourcePatternResolver;
    @Mock
    private JobOutputPdfVerifier jobOutputPdfVerifier;

    private JobController jobController;

    @BeforeEach
    void setUp() {
        when(jobOutputPdfVerifier.isPdfDownloadOutput(anyString(), anyString(), any())).thenReturn(true);
        when(jobOutputPdfVerifier.isVerifiedPdfScoreResult(any())).thenReturn(true);
        jobController = new JobController(
                musicJobService,
                scoreDownloadHistoryService,
                libraryScoreSaveService,
                s3PresignedFileService,
                jobOutputPdfVerifier,
                resourcePatternResolver
        );
    }

    @Test
    void saveToLibrarySavesAllPdfOutputsEvenWhenBassScoreResultAlreadySaved() {
        MusicJob job = MusicJob.pending("https://example.com/watch?v=abc");
        ReflectionTestUtils.setField(job, "id", 10L);
        job.updateStatus(JobStatus.DONE, "https://cdn.example.com/full.pdf", null, null, null, "My Song");

        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://cdn.example.com/My_Song_bass.pdf");
        outputs.put("drums_pdf", "https://cdn.example.com/My_Song_drums.pdf");
        outputs.put("stem_bass", "https://cdn.example.com/stems/bass.wav");
        job.updateOutputs(JobOutputsCodec.serialize(outputs));

        ScoreResult bass = ScoreResult.create(
                job,
                "BASS",
                "베이스",
                "My_Song_bass.pdf",
                outputs.get("bass_pdf"),
                null,
                "bass_pdf"
        );
        ReflectionTestUtils.setField(bass, "id", 1L);

        User user = User.social(AuthProvider.GOOGLE, "google-1", "u@example.com", "tester", null);
        ReflectionTestUtils.setField(user, "id", 1L);
        UserPrincipal principal = new UserPrincipal(user);
        when(musicJobService.getJobForLibrarySave(10L)).thenReturn(job);
        when(musicJobService.getResults(10L)).thenReturn(List.of(bass));
        when(libraryScoreSaveService.saveOutputPart(
                eq(principal),
                eq(job),
                eq("bass_pdf"),
                eq(outputs.get("bass_pdf")),
                any()
        )).thenReturn(true);
        when(libraryScoreSaveService.saveOutputPart(
                eq(principal),
                eq(job),
                eq("drums_pdf"),
                eq(outputs.get("drums_pdf")),
                any()
        )).thenReturn(true);

        ResponseEntity<JobLibrarySaveResponse> response = jobController.saveToLibrary(10L, principal);

        assertThat(response.getBody().savedCount()).isEqualTo(2);
        verify(libraryScoreSaveService).saveOutputPart(
                eq(principal),
                eq(job),
                eq("bass_pdf"),
                eq(outputs.get("bass_pdf")),
                any()
        );
        verify(libraryScoreSaveService).saveOutputPart(
                eq(principal),
                eq(job),
                eq("drums_pdf"),
                eq(outputs.get("drums_pdf")),
                any()
        );
    }
}
