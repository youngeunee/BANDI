package com.haribo.bandibe.attendance.repository;

import com.haribo.bandibe.attendance.domain.FaceCapture;
import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FaceCaptureRepository extends JpaRepository<FaceCapture, Long> {

    List<FaceCapture> findTop20ByUserIdOrderByCreatedAtDesc(Long userId);

    List<FaceCapture> findTop20ByUserIdAndPurposeOrderByCreatedAtDesc(Long userId, FaceCapturePurpose purpose);

    List<FaceCapture> findTop100ByPurposeInOrderByCreatedAtDesc(Collection<FaceCapturePurpose> purposes);
}
