package com.haribo.bandibe.score.service;

import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.job.support.JobOutputFileNames;
import com.haribo.bandibe.job.support.JobOutputPdfResolver;
import com.haribo.bandibe.job.support.JobOutputsCodec;
import com.haribo.bandibe.score.domain.UserDownloadedScore;
import com.haribo.bandibe.score.dto.DownloadedScoreResponse;
import com.haribo.bandibe.score.dto.FavoriteScoreResponse;
import com.haribo.bandibe.score.repository.UserDownloadedScoreRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.server.ResponseStatusException;

@RequiredArgsConstructor
@Service
public class ScoreDownloadHistoryService {

    private final UserRepository userRepository;
    private final UserDownloadedScoreRepository userDownloadedScoreRepository;
    private final S3PresignedFileService s3PresignedFileService;

    @Transactional
    public void saveIfAuthenticated(UserPrincipal principal, MusicJob job, String fileName) {
        saveIfAuthenticated(principal, job, fileName, job.getS3Url(), job.getThumbnailUrl());
    }

    @Transactional
    public void saveIfAuthenticated(UserPrincipal principal, MusicJob job, String fileName, String resultUrl, String thumbnailUrl) {
        if (principal == null) {
            return;
        }
        if (!JobOutputFileNames.isPdfOutputEntry("result", resultUrl)) {
            return;
        }

        Long userId = principal.getId();
        Long jobId = job.getId();
        var existingScores = userDownloadedScoreRepository.findAllByUser_IdAndMusicJob_Id(userId, jobId);
        if (!existingScores.isEmpty()) {
            UserDownloadedScore jobLevel = existingScores.stream()
                    .filter(score -> score.getScoreResult() == null)
                    .findFirst()
                    .orElse(null);
            if (jobLevel != null) {
                jobLevel.updateTarget(fileName, resultUrl, thumbnailUrl);
                return;
            }
            // 파트별 저장(result-urls)이 이미 있으면 job 단위 중복 행을 만들지 않음
            return;
        }

        userRepository.findById(userId).ifPresent(user -> saveIgnoringDuplicate(user, job, fileName, resultUrl, thumbnailUrl));
    }

    @Transactional
    public void saveScoreResultIfAuthenticated(UserPrincipal principal, ScoreResult scoreResult) {
        if (principal == null) {
            return;
        }
        if (!JobOutputFileNames.isPdfOutputEntry(scoreResult.getOutputKey(), scoreResult.getS3Url())) {
            return;
        }

        Long userId = principal.getId();
        UserDownloadedScore existingScore = userDownloadedScoreRepository.findByUser_IdAndScoreResult_Id(userId, scoreResult.getId())
                .orElse(null);
        if (existingScore != null) {
            existingScore.updateTarget(
                    scoreResult.getFileName(),
                    scoreResult.getS3Url(),
                    scoreResult.getThumbnailUrl(),
                    scoreResult.getPartType(),
                    scoreResult.getDisplayName(),
                    scoreResult.getOutputKey()
            );
            return;
        }

        userRepository.findById(userId).ifPresent(user -> saveIgnoringDuplicate(user, scoreResult));
    }

    @Transactional(readOnly = true)
    public List<DownloadedScoreResponse> findMine(UserPrincipal principal) {
        if (principal == null) {
            return List.of();
        }

        return userDownloadedScoreRepository.findByUser_IdOrderByDownloadedAtDesc(principal.getId()).stream()
                .map(DownloadedScoreResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<DownloadedScoreResponse> findFavorites(UserPrincipal principal) {
        if (principal == null) {
            return List.of();
        }

        return userDownloadedScoreRepository.findByUser_IdAndFavoriteTrueOrderByFavoritedAtDesc(principal.getId()).stream()
                .map(DownloadedScoreResponse::from)
                .toList();
    }

    @Transactional
    public FavoriteScoreResponse markFavorite(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        score.markFavorite();
        return FavoriteScoreResponse.from(score);
    }

    @Transactional
    public FavoriteScoreResponse unmarkFavorite(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        score.unmarkFavorite();
        return FavoriteScoreResponse.from(score);
    }

    @Transactional
    public void delete(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        userDownloadedScoreRepository.delete(score);
    }

    @Transactional
    public void deleteByJob(UserPrincipal principal, Long jobId) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        List<UserDownloadedScore> scores = userDownloadedScoreRepository.findAllByUser_IdAndMusicJob_Id(principal.getId(), jobId);
        if (scores.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Score not found.");
        }
        userDownloadedScoreRepository.deleteAll(scores);
    }

    @Transactional(readOnly = true)
    public String createDownloadUrl(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        return s3PresignedFileService.createPresignedGetUrl(score.getResultUrl(), score.getFileName(), true);
    }

    @Transactional(readOnly = true)
    public S3ObjectContent loadPdfForViewer(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        MusicJob job = score.getMusicJob();
        String partType = score.getScoreResult() != null ? score.getScoreResult().getPartType() : null;
        String pdfObjectUrl = JobOutputPdfResolver.resolvePdfUrl(
                score.getResultUrl(),
                JobOutputsCodec.deserialize(job.getOutputsJson()),
                partType
        );
        if (!StringUtils.hasText(pdfObjectUrl)) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "PDF is not available for this score."
            );
        }

        S3ObjectContent content = s3PresignedFileService.fetchObject(pdfObjectUrl);
        if (!JobOutputPdfResolver.isPdfBytes(content.bytes())) {
            throw new ResponseStatusException(
                    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                    "Stored score file is not a PDF. Regenerate the job with PDF outputs."
            );
        }
        return new S3ObjectContent(content.bytes(), MediaType.APPLICATION_PDF_VALUE);
    }

    @Transactional(readOnly = true)
    public String createThumbnailUrl(UserPrincipal principal, Long scoreId) {
        UserDownloadedScore score = findOwnedScore(principal, scoreId);
        if (score.getThumbnailUrl() == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Thumbnail is not available.");
        }
        return s3PresignedFileService.createPresignedGetUrl(score.getThumbnailUrl(), score.getFileName() + ".thumbnail", false);
    }

    private UserDownloadedScore findOwnedScore(UserPrincipal principal, Long scoreId) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }
        return userDownloadedScoreRepository.findByIdAndUser_Id(scoreId, principal.getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Score not found."));
    }

    private void saveIgnoringDuplicate(User user, MusicJob job, String fileName, String resultUrl, String thumbnailUrl) {
        try {
            userDownloadedScoreRepository.saveAndFlush(UserDownloadedScore.create(user, job, fileName, resultUrl, thumbnailUrl));
        } catch (DataIntegrityViolationException ignored) {
            // Another request may have saved the same user/job pair first.
        }
    }

    private void saveIgnoringDuplicate(User user, ScoreResult scoreResult) {
        try {
            userDownloadedScoreRepository.saveAndFlush(UserDownloadedScore.create(user, scoreResult));
        } catch (DataIntegrityViolationException ignored) {
            // Another request may have saved the same score result first.
        }
    }
}
