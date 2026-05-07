package com.haribo.bandibe.job.repository;

import com.haribo.bandibe.job.domain.MusicJob;
import org.springframework.data.jpa.repository.JpaRepository;

public interface MusicJobRepository extends JpaRepository<MusicJob, Long> {
}
