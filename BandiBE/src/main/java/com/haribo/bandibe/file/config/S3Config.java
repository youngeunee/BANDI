package com.haribo.bandibe.file.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Configuration
public class S3Config {

    @Bean
    public S3Client s3Client(FileUploadProperties fileUploadProperties) {
        return S3Client.builder()
                .region(Region.of(fileUploadProperties.getS3().getRegion()))
                .build();
    }

    @Bean
    public S3Presigner s3Presigner(FileUploadProperties fileUploadProperties) {
        return S3Presigner.builder()
                .region(Region.of(fileUploadProperties.getS3().getRegion()))
                .build();
    }
}
