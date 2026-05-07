package com.haribo.bandibe.ai.service;

import com.haribo.bandibe.ai.dto.AiProcessRequest;
import com.haribo.bandibe.ai.exception.AiProcessingException;
import com.haribo.bandibe.file.config.FileUploadProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.util.unit.DataSize;
import org.springframework.web.client.RestClient;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class UrlMp3StorageServiceTest {

    private S3Client s3Client;
    private UrlMp3StorageService urlMp3StorageService;
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() {
        RestClient.Builder restClientBuilder = RestClient.builder();
        server = MockRestServiceServer.bindTo(restClientBuilder).build();

        FileUploadProperties properties = new FileUploadProperties();
        properties.setMaxSize(DataSize.ofMegabytes(30));
        properties.getS3().setBucket("bandi-bucket");
        properties.getS3().setFinalKeyPrefix("bandi/uploads");

        s3Client = mock(S3Client.class);
        urlMp3StorageService = new UrlMp3StorageService(restClientBuilder, s3Client, properties);
    }

    @Test
    void storeDownloadsMp3AndUploadsToS3() {
        server.expect(once(), requestTo("https://cdn.example.com/music/sample.mp3"))
                .andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess("mp3-bytes".getBytes(), MediaType.valueOf("audio/mpeg")));

        AiProcessRequest request = urlMp3StorageService.store("https://cdn.example.com/music/sample.mp3");

        assertThat(request.bucket()).isEqualTo("bandi-bucket");
        assertThat(request.key()).startsWith("bandi/uploads/url/audio/");
        assertThat(request.key()).endsWith("-sample.mp3");
        verify(s3Client).putObject(any(PutObjectRequest.class), any(software.amazon.awssdk.core.sync.RequestBody.class));
        server.verify();
    }

    @Test
    void storeRejectsNonMp3Url() {
        assertThatThrownBy(() -> urlMp3StorageService.store("https://cdn.example.com/music/sample.wav"))
                .isInstanceOf(AiProcessingException.class)
                .hasMessageContaining("Only mp3 inputs are supported");
    }

    @Test
    void storeRejectsTooLargeDownload() {
        FileUploadProperties properties = new FileUploadProperties();
        properties.setMaxSize(DataSize.ofBytes(3));
        properties.getS3().setBucket("bandi-bucket");
        properties.getS3().setFinalKeyPrefix("bandi/uploads");

        RestClient.Builder restClientBuilder = RestClient.builder();
        MockRestServiceServer smallLimitServer = MockRestServiceServer.bindTo(restClientBuilder).build();
        UrlMp3StorageService service = new UrlMp3StorageService(restClientBuilder, s3Client, properties);

        smallLimitServer.expect(once(), requestTo("https://cdn.example.com/music/sample.mp3"))
                .andRespond(withSuccess("too-large".getBytes(), MediaType.valueOf("audio/mpeg")));

        assertThatThrownBy(() -> service.store("https://cdn.example.com/music/sample.mp3"))
                .isInstanceOf(AiProcessingException.class)
                .hasMessageContaining("maximum allowed size");

        smallLimitServer.verify();
    }
}
