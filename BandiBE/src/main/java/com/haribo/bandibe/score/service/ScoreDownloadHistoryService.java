package com.haribo.bandibe.score.service;

import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import com.haribo.bandibe.job.domain.MusicJob;
import com.haribo.bandibe.job.domain.ScoreResult;
import com.haribo.bandibe.score.domain.UserDownloadedScore;
import com.haribo.bandibe.score.dto.DownloadedScoreResponse;
import com.haribo.bandibe.score.dto.FavoriteScoreResponse;
import com.haribo.bandibe.score.repository.UserDownloadedScoreRepository;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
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

        Long userId = principal.getId();
        Long jobId = job.getId();
        UserDownloadedScore existingScore = userDownloadedScoreRepository.findByUser_IdAndMusicJob_Id(userId, jobId)
                .orElse(null);
        if (existingScore != null) {
            existingScore.updateTarget(fileName, resultUrl, thumbnailUrl);
            return;
        }

        userRepository.findById(userId).ifPresent(user -> saveIgnoringDuplicate(user, job, fileName, resultUrl, thumbnailUrl));
    }

    @Transactional
    public void saveScoreResultIfAuthenticated(UserPrincipal principal, ScoreResult scoreResult) {
        if (principal == null) {
            return;
        }

        Long userId = principal.getId();
        UserDownloadedScore existingScore = userDownloadedScoreRepository.findByUser_IdAndScoreResult_Id(userId, scoreResult.getId())
                .orElse(null);
        if (existingScore != null) {
            existingScore.updateTarget(scoreResult.getFileName(), scoreResult.getS3Url(), scoreResult.getThumbnailUrl());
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
