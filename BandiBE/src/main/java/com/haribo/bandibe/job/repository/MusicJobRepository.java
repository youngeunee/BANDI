package com.haribo.bandibe.job.repository;

import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.domain.MusicJob;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MusicJobRepository extends JpaRepository<MusicJob, Long> {

    List<MusicJob> findTop100ByStatusOrderByUpdatedAtDesc(JobStatus status);

    Optional<MusicJob> findFirstByStatusAndUrlOrderByUpdatedAtDesc(JobStatus status, String url);

    @Query("""
            SELECT j FROM MusicJob j
            WHERE j.status = :status
            AND (
              j.url LIKE CONCAT('%v=', :videoId, '%')
              OR j.url LIKE CONCAT('%youtu.be/', :videoId)
              OR j.url LIKE CONCAT('%/shorts/', :videoId, '%')
            )
            ORDER BY j.updatedAt DESC
            """)
    List<MusicJob> findByStatusAndYoutubeVideoId(
            @Param("status") JobStatus status,
            @Param("videoId") String videoId,
            Pageable pageable
    );
}
