package com.haribo.bandibe.score.service;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.support.JobOutputPdfVerifier;
import com.haribo.bandibe.score.domain.UserDownloadedScore;
import com.haribo.bandibe.score.repository.UserDownloadedScoreRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ScoreDownloadHistoryServiceTest {

    private UserRepository userRepository;
    private UserDownloadedScoreRepository userDownloadedScoreRepository;
    private S3PresignedFileService s3PresignedFileService;
    private JobOutputPdfVerifier jobOutputPdfVerifier;
    private ScoreDownloadHistoryService scoreDownloadHistoryService;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        userDownloadedScoreRepository = mock(UserDownloadedScoreRepository.class);
        s3PresignedFileService = mock(S3PresignedFileService.class);
        jobOutputPdfVerifier = mock(JobOutputPdfVerifier.class);
        when(jobOutputPdfVerifier.isPdfOutputEntry(anyString(), anyString())).thenReturn(true);
        when(jobOutputPdfVerifier.isVerifiedPdfScoreResult(any())).thenReturn(true);
        scoreDownloadHistoryService = new ScoreDownloadHistoryService(
                userRepository,
                userDownloadedScoreRepository,
                s3PresignedFileService,
                jobOutputPdfVerifier
        );
    }

    @Test
    void saveIfAuthenticatedSkipsAnonymousDownload() {
        MusicJob job = doneJob();

        scoreDownloadHistoryService.saveIfAuthenticated(null, job, "result.pdf");

        verify(userDownloadedScoreRepository, never()).saveAndFlush(any());
    }

    @Test
    void saveIfAuthenticatedUpdatesAlreadySavedScore() {
        User user = user();
        MusicJob job = doneJob();
        UserDownloadedScore existingScore = UserDownloadedScore.create(user, job, "old.pdf", "https://example.com/old.pdf", null);
        when(userDownloadedScoreRepository.findAllByUser_IdAndMusicJob_Id(1L, 10L))
                .thenReturn(List.of(existingScore));

        scoreDownloadHistoryService.saveIfAuthenticated(new UserPrincipal(user), job, "result.pdf");

        verify(userRepository, never()).findById(1L);
        verify(userDownloadedScoreRepository, never()).saveAndFlush(any());
    }

    @Test
    void saveIfAuthenticatedSkipsWhenPartScoresAlreadySaved() {
        User user = user();
        MusicJob job = doneJob();
        UserDownloadedScore partScore = UserDownloadedScore.create(user, doneJob(), "part.musicxml");
        when(userDownloadedScoreRepository.findAllByUser_IdAndMusicJob_Id(1L, 10L))
                .thenReturn(List.of(partScore));

        scoreDownloadHistoryService.saveIfAuthenticated(new UserPrincipal(user), job, "result.pdf");

        verify(userDownloadedScoreRepository, never()).saveAndFlush(any());
    }

    @Test
    void saveIfAuthenticatedSavesFirstDownload() {
        User user = user();
        MusicJob job = doneJob();
        when(userRepository.findById(1L)).thenReturn(Optional.of(user));

        scoreDownloadHistoryService.saveIfAuthenticated(new UserPrincipal(user), job, "result.pdf");

        verify(userDownloadedScoreRepository).saveAndFlush(any(UserDownloadedScore.class));
    }

    @Test
    void markFavoriteMarksOwnedScore() {
        User user = user();
        UserDownloadedScore score = UserDownloadedScore.create(user, doneJob(), "result.pdf");
        ReflectionTestUtils.setField(score, "id", 100L);
        when(userDownloadedScoreRepository.findByIdAndUser_Id(100L, 1L)).thenReturn(Optional.of(score));

        var response = scoreDownloadHistoryService.markFavorite(new UserPrincipal(user), 100L);

        assertThat(response.favorite()).isTrue();
        assertThat(response.favoritedAt()).isNotNull();
    }

    @Test
    void loadPdfForViewerReturnsPdfBytesFromS3() {
        User user = user();
        MusicJob job = doneJob();
        job.updateOutputs("{\"bass_pdf\":\"https://bucket.s3.ap-northeast-2.amazonaws.com/bass.pdf\"}");
        ScoreResult scoreResult = ScoreResult.create(
                job,
                "BASS",
                "베이스",
                "My_Song_bass.pdf",
                "https://bucket.s3.ap-northeast-2.amazonaws.com/My_Song_bass.pdf",
                (String) null,
                "bass_pdf"
        );
        UserDownloadedScore score = UserDownloadedScore.create(user, job, scoreResult);
        ReflectionTestUtils.setField(score, "id", 100L);
        when(userDownloadedScoreRepository.findByIdAndUser_Id(100L, 1L)).thenReturn(Optional.of(score));
        when(s3PresignedFileService.fetchObject(eq("https://bucket.s3.ap-northeast-2.amazonaws.com/My_Song_bass.pdf")))
                .thenReturn(new S3ObjectContent(new byte[] {'%', 'P', 'D', 'F'}, "application/pdf"));

        S3ObjectContent content = scoreDownloadHistoryService.loadPdfForViewer(new UserPrincipal(user), 100L);

        assertThat(content.bytes()).startsWith((byte) '%', (byte) 'P', (byte) 'D', (byte) 'F');
    }

    @Test
    void loadPdfForViewerRejectsNonPdfBytes() {
        User user = user();
        MusicJob job = doneJob();
        job.updateOutputs("{\"bass_pdf\":\"https://bucket.s3.ap-northeast-2.amazonaws.com/bass.pdf\"}");
        UserDownloadedScore score = UserDownloadedScore.create(
                user,
                job,
                "bass.pdf",
                "https://bucket.s3.ap-northeast-2.amazonaws.com/bass.pdf",
                null
        );
        ReflectionTestUtils.setField(score, "id", 100L);
        when(userDownloadedScoreRepository.findByIdAndUser_Id(100L, 1L)).thenReturn(Optional.of(score));
        when(s3PresignedFileService.fetchObject(any()))
                .thenReturn(new S3ObjectContent("<?xml".getBytes(), "application/xml"));

        assertThatThrownBy(() -> scoreDownloadHistoryService.loadPdfForViewer(new UserPrincipal(user), 100L))
                .hasMessageContaining("not a PDF");
    }

    @Test
    void unmarkFavoriteUnmarksOwnedScore() {
        User user = user();
        UserDownloadedScore score = UserDownloadedScore.create(user, doneJob(), "result.pdf");
        ReflectionTestUtils.setField(score, "id", 100L);
        score.markFavorite();
        when(userDownloadedScoreRepository.findByIdAndUser_Id(100L, 1L)).thenReturn(Optional.of(score));

        var response = scoreDownloadHistoryService.unmarkFavorite(new UserPrincipal(user), 100L);

        assertThat(response.favorite()).isFalse();
        assertThat(response.favoritedAt()).isNull();
    }

    private User user() {
        User user = User.social(AuthProvider.GOOGLE, "google-user-id", "user@example.com", "tester", null);
        ReflectionTestUtils.setField(user, "id", 1L);
        return user;
    }

    private MusicJob doneJob() {
        MusicJob job = MusicJob.pending("https://example.com/music.mp3");
        ReflectionTestUtils.setField(job, "id", 10L);
        job.updateStatus(JobStatus.DONE, "https://example.com/result.pdf", "https://example.com/thumbnail.png", 1000L, null, null);
        return job;
    }
}
