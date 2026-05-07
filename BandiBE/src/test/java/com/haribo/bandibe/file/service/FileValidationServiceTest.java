package com.haribo.bandibe.file.service;

import com.haribo.bandibe.file.config.FileUploadProperties;
import com.haribo.bandibe.file.domain.StoredFileType;
import com.haribo.bandibe.file.domain.ValidatedFileRequest;
import com.haribo.bandibe.file.domain.ValidatedStoredObject;
import com.haribo.bandibe.file.dto.FilePresignRequest;
import com.haribo.bandibe.file.exception.FileUploadException;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.util.unit.DataSize;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FileValidationServiceTest {

    private FileValidationService fileValidationService;

    @BeforeEach
    void setUp() {
        FileUploadProperties properties = new FileUploadProperties();
        properties.setMaxSize(DataSize.ofMegabytes(30));
        properties.setAllowedExtensionMimeTypes(Map.of(
                "pdf", Set.of("application/pdf"),
                "mid", Set.of("audio/midi", "audio/x-midi", "audio/mid", "audio/sp-midi"),
                "midi", Set.of("audio/midi", "audio/x-midi", "audio/mid", "audio/sp-midi"),
                "xml", Set.of("application/xml", "text/xml"),
                "musicxml", Set.of("application/vnd.recordare.musicxml+xml", "application/xml", "text/xml"),
                "mxl", Set.of("application/vnd.recordare.musicxml", "application/vnd.recordare.musicxml+xml", "application/xml"),
                "mp3", Set.of("audio/mpeg", "audio/mp3"),
                "m4a", Set.of("audio/mp4", "audio/x-m4a"),
                "wav", Set.of("audio/wav", "audio/x-wav", "audio/wave")
        ));
        fileValidationService = new FileValidationService(properties);
    }

    @Test
    void validatePresignRequestReturnsSanitizedFileNameForValidMp3() {
        FilePresignRequest request = new FilePresignRequest(
                "..\\\\unsafe path\\\\sample track?.mp3",
                "audio/mpeg",
                2048L,
                "reviews/tmp",
                null
        );

        ValidatedFileRequest validatedFile = fileValidationService.validatePresignRequest(request);

        assertThat(validatedFile.sanitizedFileName()).isEqualTo("sample-track.mp3");
        assertThat(validatedFile.contentType()).isEqualTo("audio/mpeg");
        assertThat(validatedFile.domain()).isEqualTo("reviews/tmp");
        assertThat(validatedFile.fileType()).isEqualTo(StoredFileType.AUDIO);
    }

    @Test
    void validatePresignRequestAcceptsM4a() {
        FilePresignRequest request = new FilePresignRequest(
                "voice memo.m4a",
                "audio/mp4",
                4096L,
                "records",
                null
        );

        ValidatedFileRequest validatedFile = fileValidationService.validatePresignRequest(request);

        assertThat(validatedFile.sanitizedFileName()).isEqualTo("voice-memo.m4a");
        assertThat(validatedFile.contentType()).isEqualTo("audio/mp4");
        assertThat(validatedFile.fileType()).isEqualTo(StoredFileType.AUDIO);
    }

    @Test
    void validatePresignRequestRejectsUnsupportedExtension() {
        FilePresignRequest request = new FilePresignRequest(
                "notes.exe",
                "application/octet-stream",
                512L,
                "reviews",
                null
        );

        assertThatThrownBy(() -> fileValidationService.validatePresignRequest(request))
                .isInstanceOf(FileUploadException.class)
                .hasMessageContaining("Unsupported file extension");
    }

    @Test
    void validatePresignRequestRejectsInvalidMimeType() {
        FilePresignRequest request = new FilePresignRequest(
                "track.mp3",
                "text/plain",
                1024L,
                "reviews",
                null
        );

        assertThatThrownBy(() -> fileValidationService.validatePresignRequest(request))
                .isInstanceOf(FileUploadException.class)
                .hasMessageContaining("Declared content type is not allowed");
    }

    @Test
    void validatePresignRequestInfersMusicXmlFileTypeFromExtension() {
        FilePresignRequest request = new FilePresignRequest(
                "lead-sheet.musicxml",
                "application/vnd.recordare.musicxml+xml",
                1024L,
                "projects/day6-cover",
                null
        );

        ValidatedFileRequest validatedFile = fileValidationService.validatePresignRequest(request);

        assertThat(validatedFile.fileType()).isEqualTo(StoredFileType.MUSICXML);
    }

    @Test
    void validatePresignRequestFallsBackToDefaultDomain() {
        FilePresignRequest request = new FilePresignRequest(
                "score.pdf",
                "application/pdf",
                1024L,
                null,
                "pdf"
        );

        ValidatedFileRequest validatedFile = fileValidationService.validatePresignRequest(request);

        assertThat(validatedFile.domain()).isEqualTo("default");
        assertThat(validatedFile.fileType()).isEqualTo(StoredFileType.PDF);
    }

    @Test
    void validatePresignRequestRejectsMismatchedFileType() {
        FilePresignRequest request = new FilePresignRequest(
                "bass.mid",
                "audio/midi",
                1024L,
                "projects/day6-cover",
                "pdf"
        );

        assertThatThrownBy(() -> fileValidationService.validatePresignRequest(request))
                .isInstanceOf(FileUploadException.class)
                .hasMessageContaining("requested file type does not match");
    }

    @Test
    void validateUploadedObjectRejectsMismatchedSize() {
        HeadObjectResponse response = HeadObjectResponse.builder()
                .contentLength(2048L)
                .contentType("audio/mpeg")
                .metadata(Map.of(
                        "original-file-name", "track.mp3",
                        "domain", "reviews",
                        "expected-size", "1024",
                        "expected-content-type", "audio/mpeg"
                ))
                .build();

        assertThatThrownBy(() -> fileValidationService.validateUploadedObject(
                "tmp/uploads/reviews/2026/04/21/uuid-track.mp3",
                response
        ))
                .isInstanceOf(FileUploadException.class)
                .hasMessageContaining("size does not match");
    }

    @Test
    void validateUploadedObjectReturnsMetadataForValidObject() {
        HeadObjectResponse response = HeadObjectResponse.builder()
                .contentLength(1024L)
                .contentType("audio/mpeg")
                .metadata(Map.of(
                        "original-file-name", "track.mp3",
                        "domain", "reviews",
                        "expected-size", "1024",
                        "expected-content-type", "audio/mpeg"
                ))
                .build();

        ValidatedStoredObject validatedStoredObject = fileValidationService.validateUploadedObject(
                "tmp/uploads/reviews/2026/04/21/uuid-track.mp3",
                response
        );

        assertThat(validatedStoredObject.originalFileName()).isEqualTo("track.mp3");
        assertThat(validatedStoredObject.domain()).isEqualTo("reviews");
        assertThat(validatedStoredObject.contentType()).isEqualTo("audio/mpeg");
        assertThat(validatedStoredObject.fileType()).isEqualTo(StoredFileType.AUDIO);
    }
}
