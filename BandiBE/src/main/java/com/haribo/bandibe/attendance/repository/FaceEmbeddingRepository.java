package com.haribo.bandibe.attendance.repository;

import com.haribo.bandibe.attendance.domain.FaceEmbedding;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FaceEmbeddingRepository extends JpaRepository<FaceEmbedding, Long> {

    List<FaceEmbedding> findByUserIdAndActiveTrueOrderByCreatedAtDesc(Long userId);

    List<FaceEmbedding> findTop1000ByActiveTrueOrderByCreatedAtDesc();
}
