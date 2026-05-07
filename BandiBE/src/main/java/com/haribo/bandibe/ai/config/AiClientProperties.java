package com.haribo.bandibe.ai.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;

@Getter
@Setter
@ConfigurationProperties(prefix = "app.ai")
public class AiClientProperties {

    private String baseUrl;
    private String processPath = "/process";
    private String apiKey;
}
