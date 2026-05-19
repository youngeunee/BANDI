package com.haribo.bandibe.job.support;

import java.util.LinkedHashMap;
import java.util.Map;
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

    @Test
    void forcesPdfExtensionWhenOutputKeyIsPdfEvenIfUrlBasenameIsMusicxml() {
        String name = JobOutputFileNames.resolveDownloadFileName(
                "자처",
                "guitar_chords_pdf",
                "https://cdn.example.com/bandi/job-1/자처_guitar_chords.musicxml"
        );
        assertThat(name).isEqualTo("자처_guitar_chords.pdf");
    }

    @Test
    void doesNotTreatTitleSubstringMusicxmlAsMusicxmlExtension() {
        String name = JobOutputFileNames.resolveDownloadFileName(
                "MusicXML Tutorial",
                "drums_pdf",
                "https://cdn.example.com/bandi/job-2/MusicXML_Tutorial_drums.pdf"
        );
        assertThat(name).isEqualTo("MusicXML_Tutorial_drums.pdf");
    }

    @Test
    void isPdfDownloadOutputRejectsMusicxmlKeys() {
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "guitar_chords_musicxml",
                "https://cdn.example.com/a.musicxml"
        )).isFalse();
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "guitar_chords_pdf",
                "https://cdn.example.com/a.pdf"
        )).isTrue();
    }

    @Test
    void isPdfDownloadOutputRejectsPdfKeyWithMusicxmlUrl() {
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "guitar_chords_pdf",
                "https://cdn.example.com/a.musicxml"
        )).isFalse();
    }

    @Test
    void isPdfOutputEntryAcceptsPdfKeyWithoutPdfSuffixInUrl() {
        assertThat(JobOutputFileNames.isPdfOutputEntry(
                "guitar_melody_pdf",
                "https://cdn.example.com/bandi/job-99/My_Song_guitar_melody"
        )).isTrue();
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "guitar_melody_pdf",
                "https://cdn.example.com/bandi/job-99/My_Song_guitar_melody",
                Map.of(
                        "guitar_melody_pdf", "https://cdn.example.com/bandi/job-99/My_Song_guitar_melody",
                        "bass_pdf", "https://cdn.example.com/bandi/job-99/My_Song_bass.pdf"
                )
        )).isTrue();
    }

    @Test
    void isPdfDownloadOutputRejectsMp3AndZipUrls() {
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "drums_pdf",
                "https://cdn.example.com/a.mp3"
        )).isFalse();
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "drums_pdf",
                "https://cdn.example.com/a.zip"
        )).isFalse();
    }

    @Test
    void isPdfDownloadOutputRejectsStemKeys() {
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "stem_drums",
                "https://cdn.example.com/stem.wav"
        )).isFalse();
    }

    @Test
    void isPdfDownloadOutputRejectsSourceStemKeysWhenPdfOutputsExist() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("drums_pdf", "https://cdn.example.com/bandi/25/자처_drums.pdf");
        outputs.put(
                "source_최종_drums",
                "https://cdn.example.com/bandi/25/score_source_최종_drums.musicxml"
        );

        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "source_최종_drums",
                outputs.get("source_최종_drums"),
                outputs
        )).isFalse();
        assertThat(JobOutputFileNames.isPdfDownloadOutput(
                "drums_pdf",
                outputs.get("drums_pdf"),
                outputs
        )).isTrue();
    }
}
