package com.haribo.bandibe.job.worker;

import com.haribo.bandibe.job.config.WorkerClientProperties;
import com.haribo.bandibe.job.domain.JobStatus;
import com.haribo.bandibe.job.dto.WorkerJobStatusResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withAccepted;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class WorkerJobClientTest {

    private WorkerClientProperties properties;
    private WorkerJobClient workerJobClient;
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() {
        RestClient.Builder restClientBuilder = RestClient.builder();
        server = MockRestServiceServer.bindTo(restClientBuilder).build();

        properties = new WorkerClientProperties();
        properties.setBaseUrl("http://localhost:8000");
        properties.setJobsPath("/jobs");
        properties.setApiToken("worker-token");

        workerJobClient = new WorkerJobClient(restClientBuilder, properties);
    }

    @Test
    void submitPostsJobToWorker() {
        server.expect(once(), requestTo("http://localhost:8000/jobs"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer worker-token"))
                .andExpect(jsonPath("$.jobId").value("123"))
                .andExpect(jsonPath("$.url").value("https://example.com/music"))
                .andRespond(withAccepted());

        workerJobClient.submit(123L, "https://example.com/music", null);

        server.verify();
    }

    @Test
    void getStatusFetchesJobStatusFromWorker() {
        server.expect(once(), requestTo("http://localhost:8000/jobs/123"))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", "Bearer worker-token"))
                .andRespond(withSuccess("""
                        {
                          "jobId": "123",
                          "url": "https://example.com/music",
                          "status": "DONE",
                          "s3Url": "https://example.com/result.mp3"
                        }
                        """, MediaType.APPLICATION_JSON));

        WorkerJobStatusResponse response = workerJobClient.getStatus(123L);

        assertThat(response.status()).isEqualTo(JobStatus.DONE);
        assertThat(response.s3Url()).isEqualTo("https://example.com/result.mp3");
        server.verify();
    }
}
