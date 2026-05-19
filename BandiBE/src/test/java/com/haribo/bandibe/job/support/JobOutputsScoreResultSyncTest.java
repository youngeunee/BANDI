package com.haribo.bandibe.job.support;

import com.haribo.bandibe.job.dto.ScoreResultRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobOutputsScoreResultSyncTest {

    @Test
    void mapsPdfOutputsToScoreResultsWithTitleInstrumentFileName() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://cdn.example.com/bandi/job-99/My_Song_bass.pdf");
        outputs.put("drums_pdf", "https://cdn.example.com/bandi/job-99/My_Song_drums.pdf");
        outputs.put("bass_musicxml", "https://cdn.example.com/bandi/job-99/My_Song_bass.musicxml");

        List<ScoreResultRequest> results = JobOutputsScoreResultSync.toScoreResultRequests(
                99L,
                "My Song",
                outputs,
                "https://cdn.example.com/thumb.png"
        );

        assertThat(results).hasSize(2);
        assertThat(results).extracting(ScoreResultRequest::partType)
                .containsExactly("BASS", "DRUMS");
        assertThat(results.get(0).fileName()).isEqualTo("My_Song_bass.pdf");
        assertThat(results.get(0).outputKey()).isEqualTo("bass_pdf");
        assertThat(results.get(0).displayName()).isEqualTo("베이스");
    }

    @Test
    void skipsSourceStemKeysWhenSyncingPdfOutputs() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("drums_pdf", "https://cdn.example.com/bandi/25/자처_drums.pdf");
        outputs.put(
                "source_최종_drums",
                "https://cdn.example.com/bandi/25/score_source_최종_drums.musicxml"
        );

        List<ScoreResultRequest> results = JobOutputsScoreResultSync.toScoreResultRequests(
                25L,
                "자처",
                outputs,
                null
        );

        assertThat(results).hasSize(1);
        assertThat(results.get(0).outputKey()).isEqualTo("drums_pdf");
    }

    @Test
    void skipsMusicxmlWhenNoPdfOutputs() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_musicxml", "https://cdn.example.com/job/bass.musicxml");

        List<ScoreResultRequest> results = JobOutputsScoreResultSync.toScoreResultRequests(
                42L,
                "Test",
                outputs,
                null
        );

        assertThat(results).isEmpty();
    }

    @Test
    void skipsStemKeysInOutputs() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("drums_pdf", "https://cdn.example.com/bandi/25/자처_drums.pdf");
        outputs.put("stem_drums", "https://cdn.example.com/bandi/25/stems/drums.wav");

        List<ScoreResultRequest> results = JobOutputsScoreResultSync.toScoreResultRequests(
                25L,
                "자처",
                outputs,
                null
        );

        assertThat(results).hasSize(1);
        assertThat(results.get(0).outputKey()).isEqualTo("drums_pdf");
    }
}
