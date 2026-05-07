package com.haribo.bandibe.ai.service;

import com.haribo.bandibe.ai.config.AiClientProperties;
import com.haribo.bandibe.ai.dto.AiProcessRequest;
import com.haribo.bandibe.ai.exception.AiProcessingException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class AiProcessingServiceTest {

    private AiClientProperties properties;
    private AiProcessingService aiProcessingService;
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() {
        RestClient.Builder restClientBuilder = RestClient.builder();
        server = MockRestServiceServer.bindTo(restClientBuilder).build();

        properties = new AiClientProperties();
        properties.setBaseUrl("https://ai.example.com");
        properties.setProcessPath("/analyze");
        properties.setApiKey("test-token");

        aiProcessingService = new AiProcessingService(restClientBuilder, properties);
    }

    @Test
    void processPassesMp3S3ObjectToAiServer() {
        server.expect(once(), requestTo("https://ai.example.com/analyze"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer test-token"))
                .andExpect(jsonPath("$.bucket").value("bandi-bucket"))
                .andExpect(jsonPath("$.key").value("bandi/uploads/audio/sample.mp3"))
                .andRespond(withSuccess("%PDF-1.7".getBytes(), MediaType.APPLICATION_PDF));

        byte[] response = aiProcessingService.process(new AiProcessRequest(
                "bandi-bucket",
                "bandi/uploads/audio/sample.mp3"
        ));

        assertThat(response).startsWith("%PDF".getBytes());
        server.verify();
    }

    @Test
    void processReturnsPlaceholderPdfWhenAiServerIsNotConfigured() {
        properties.setBaseUrl("");

        byte[] response = aiProcessingService.process(new AiProcessRequest(
                "bandi-bucket",
                "bandi/uploads/audio/sample.mp3"
        ));

        assertThat(response).startsWith("%PDF".getBytes());
    }

    @Test
    void processRejectsMissingBucket() {
        assertThatThrownBy(() -> aiProcessingService.process(new AiProcessRequest(
                null,
                "bandi/uploads/audio/sample.mp3"
        )))
                .isInstanceOf(AiProcessingException.class)
                .hasMessageContaining("bucket is required");
    }

    @Test
    void processRejectsS3ObjectWithoutMp3Key() {
        assertThatThrownBy(() -> aiProcessingService.process(new AiProcessRequest(
                "bandi-bucket",
                "bandi/uploads/audio/sample.wav"
        )))
                .isInstanceOf(AiProcessingException.class)
                .hasMessageContaining("Only mp3 inputs are supported");
    }
}
