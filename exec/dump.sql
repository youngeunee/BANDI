DROP TABLE IF EXISTS user_downloaded_scores;
DROP TABLE IF EXISTS score_results;
DROP TABLE IF EXISTS music_jobs;
DROP TABLE IF EXISTS users;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT NOT NULL AUTO_INCREMENT,
    provider VARCHAR(32) NOT NULL,
    provider_user_id VARCHAR(128) NOT NULL,
    email VARCHAR(320),
    name VARCHAR(100),
    picture_url VARCHAR(1024),
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_users_provider_provider_user_id UNIQUE (provider, provider_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS music_jobs (
    id BIGINT NOT NULL AUTO_INCREMENT,
    url VARCHAR(2048) NOT NULL,
    title VARCHAR(512),
    status VARCHAR(32) NOT NULL,
    s3_url VARCHAR(2048),
    thumbnail_url VARCHAR(2048),
    duration BIGINT,
    error_message TEXT,
    outputs_json TEXT,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS score_results (
    id BIGINT NOT NULL AUTO_INCREMENT,
    music_job_id BIGINT NOT NULL,
    part_type VARCHAR(50) NOT NULL,
    display_name VARCHAR(255) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    s3_url VARCHAR(2048) NOT NULL,
    thumbnail_url VARCHAR(2048),
    created_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_score_results_job_part UNIQUE (music_job_id, part_type),
    CONSTRAINT fk_score_results_music_job FOREIGN KEY (music_job_id) REFERENCES music_jobs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_downloaded_scores (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    music_job_id BIGINT NOT NULL,
    score_result_id BIGINT,
    file_name VARCHAR(255) NOT NULL,
    display_name VARCHAR(255),
    output_key VARCHAR(64),
    part_type VARCHAR(50),
    source_url VARCHAR(2048) NOT NULL,
    result_url VARCHAR(2048),
    thumbnail_url VARCHAR(2048),
    favorite BOOLEAN NOT NULL DEFAULT FALSE,
    favorited_at DATETIME(6),
    downloaded_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_user_downloaded_scores_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_user_downloaded_scores_music_job FOREIGN KEY (music_job_id) REFERENCES music_jobs (id),
    CONSTRAINT fk_user_downloaded_scores_score_result FOREIGN KEY (score_result_id) REFERENCES score_results (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE UNIQUE INDEX uk_user_downloaded_scores_user_score_result
    ON user_downloaded_scores (user_id, score_result_id);
