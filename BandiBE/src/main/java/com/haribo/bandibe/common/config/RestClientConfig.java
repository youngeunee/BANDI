package com.haribo.bandibe.common.config;

import org.springframework.boot.web.client.RestClientCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;

@Configuration
public class RestClientConfig {

    @Bean
    public RestClientCustomizer simpleClientRestClientCustomizer() {
        return builder -> builder.requestFactory(new SimpleClientHttpRequestFactory());
    }
}
