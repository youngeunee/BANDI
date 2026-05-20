package com.haribo.bandibe.score.repository;

import com.haribo.bandibe.score.domain.UserDownloadedScore;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserDownloadedScoreRepository extends JpaRepository<UserDownloadedScore, Long> {

    @Query("""
            SELECT CASE WHEN COUNT(u) > 0 THEN true ELSE false END
            FROM UserDownloadedScore u
            WHERE u.user.id = :userId
            AND (u.sourceUrl = :url OR u.musicJob.url = :url)
            """)
    boolean existsByUser_IdAndSourceUrlOrJobUrl(@Param("userId") Long userId, @Param("url") String url);

    @Query("""
            SELECT CASE WHEN COUNT(u) > 0 THEN true ELSE false END
            FROM UserDownloadedScore u
            WHERE u.user.id = :userId
              AND :videoId IS NOT NULL
              AND (
                u.sourceUrl LIKE CONCAT('%v=', :videoId, '%')
                OR u.sourceUrl LIKE CONCAT('%/shorts/', :videoId, '%')
                OR u.sourceUrl LIKE CONCAT('%youtu.be/', :videoId, '%')
                OR u.musicJob.url LIKE CONCAT('%v=', :videoId, '%')
                OR u.musicJob.url LIKE CONCAT('%/shorts/', :videoId, '%')
                OR u.musicJob.url LIKE CONCAT('%youtu.be/', :videoId, '%')
              )
            """)
    boolean existsByUser_IdAndYoutubeVideoId(
            @Param("userId") Long userId,
            @Param("videoId") String videoId
    );

    boolean existsByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    Optional<UserDownloadedScore> findByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    Optional<UserDownloadedScore> findByUser_IdAndMusicJob_IdAndOutputKey(Long userId, Long musicJobId, String outputKey);

    Optional<UserDownloadedScore> findByUser_IdAndScoreResult_Id(Long userId, Long scoreResultId);

    List<UserDownloadedScore> findAllByUser_IdAndMusicJob_Id(Long userId, Long musicJobId);

    List<UserDownloadedScore> findByUser_IdOrderByDownloadedAtDesc(Long userId);

    List<UserDownloadedScore> findByUser_IdAndFavoriteTrueOrderByFavoritedAtDesc(Long userId);

    Optional<UserDownloadedScore> findByIdAndUser_Id(Long id, Long userId);
}
