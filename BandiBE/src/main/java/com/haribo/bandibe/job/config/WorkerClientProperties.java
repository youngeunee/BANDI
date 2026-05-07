package com.haribo.bandibe.job.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Getter
@Setter
@ConfigurationProperties(prefix = "app.worker")
public class WorkerClientProperties {

    private String baseUrl = "http://localhost:8000";
    private String jobsPath = "/jobs";
    private String apiToken;
}
