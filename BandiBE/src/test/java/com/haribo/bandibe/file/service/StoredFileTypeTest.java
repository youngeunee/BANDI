package com.haribo.bandibe.file.service;

import com.haribo.bandibe.file.domain.StoredFileType;
import com.haribo.bandibe.file.exception.FileUploadException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StoredFileTypeTest {

    @Test
    void resolveInfersMusicXmlFromXmlExtension() {
        assertThat(StoredFileType.resolve(null, "xml")).isEqualTo(StoredFileType.MUSICXML);
    }

    @Test
    void resolveAcceptsFolderNameAsRequestedFileType() {
        assertThat(StoredFileType.resolve("midi", "mid")).isEqualTo(StoredFileType.MIDI);
    }

    @Test
    void resolveRejectsMismatchedRequestedFileType() {
        assertThatThrownBy(() -> StoredFileType.resolve("pdf", "mid"))
                .isInstanceOf(FileUploadException.class)
                .hasMessageContaining("requested file type does not match");
    }
}
