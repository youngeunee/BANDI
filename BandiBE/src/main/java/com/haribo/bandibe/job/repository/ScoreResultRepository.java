package com.haribo.bandibe.job.repository;

import com.haribo.bandibe.job.domain.ScoreResult;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScoreResultRepository extends JpaRepository<ScoreResult, Long> {

    List<ScoreResult> findByMusicJob_IdOrderByIdAsc(Long musicJobId);

    Optional<ScoreResult> findByMusicJob_IdAndPartType(Long musicJobId, String partType);

    Optional<ScoreResult> findByIdAndMusicJob_Id(Long id, Long musicJobId);

    void deleteByMusicJob_Id(Long musicJobId);
}
