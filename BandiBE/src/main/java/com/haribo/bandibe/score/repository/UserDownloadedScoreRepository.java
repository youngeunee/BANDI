package com.haribo.bandibe.score.repository;

import com.haribo.bandibe.score.domain.UserDownloadedScore;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserDownloadedScoreRepository extends JpaRepository<UserDownloadedScore, Long> {

    boolean existsByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    Optional<UserDownloadedScore> findByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    Optional<UserDownloadedScore> findByUser_IdAndMusicJob_IdAndOutputKey(Long userId, Long musicJobId, String outputKey);

    Optional<UserDownloadedScore> findByUser_IdAndScoreResult_Id(Long userId, Long scoreResultId);

    List<UserDownloadedScore> findAllByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    List<UserDownloadedScore> findByUser_IdOrderByDownloadedAtDesc(Long userId);

    List<UserDownloadedScore> findByUser_IdAndFavoriteTrueOrderByFavoritedAtDesc(Long userId);

    Optional<UserDownloadedScore> findByIdAndUser_Id(Long id, Long userId);
}
