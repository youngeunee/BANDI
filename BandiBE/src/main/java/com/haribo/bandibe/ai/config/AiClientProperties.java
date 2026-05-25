package com.haribo.bandibe.ai.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Getter
@Setter
@ConfigurationProperties(prefix = "app.ai")
public class AiClientProperties {

    private String baseUrl;
    private String jobsPath = "/jobs";
    private String processPath = "/process";
    private String faceEmbeddingPath = "/face/embedding";
    private String apiKey;
    /** 결과 ZIP 업로드 S3 버킷. 비어 있으면 요청에서 생략(AI 기본값 사용). */
    private String resultBucket;
    /** 결과 ZIP S3 prefix. {jobId} 치환 지원. 기본 bandi/{jobId} → result.zip */
    private String resultKeyPrefix = "bandi/{jobId}";
}
