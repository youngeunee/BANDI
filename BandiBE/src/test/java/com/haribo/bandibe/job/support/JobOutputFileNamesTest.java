package com.haribo.bandibe.job.support;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobOutputFileNamesTest {

    @Test
    void usesBasenameFromS3Url() {
        String name = JobOutputFileNames.resolveDownloadFileName(
                "My Song",
                "bass_pdf",
                "https://bandi-s3-bucket.s3.amazonaws.com/bandi/job-123/My_Song_bass.pdf"
        );
        assertThat(name).isEqualTo("My_Song_bass.pdf");
    }

    @Test
    void buildsNameFromTitleAndInstrumentWhenUrlHasNoBasename() {
        String name = JobOutputFileNames.resolveDownloadFileName("My Song", "bass_pdf", "");
        assertThat(name).isEqualTo("My_Song_bass.pdf");
    }
}
