package com.haribo.bandibe.job.support;

import com.haribo.bandibe.job.dto.ScoreResultRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobOutputsScoreResultSyncTest {

    @Test
    void mapsKnownMusicxmlOutputsToScoreResults() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_musicxml", "https://cdn.example.com/job/bass.musicxml");
        outputs.put("drums_musicxml", "https://cdn.example.com/job/drums.musicxml");
        outputs.put("guitar_melody_musicxml", "https://cdn.example.com/job/guitar_melody.musicxml");
        outputs.put("guitar_chords_musicxml", "https://cdn.example.com/job/guitar_chords.musicxml");
        outputs.put("piano_musicxml", "https://cdn.example.com/job/piano.musicxml");
        outputs.put("full_score_musicxml", "https://cdn.example.com/job/full.musicxml");
        outputs.put("source_mp3", "https://cdn.example.com/job/source.mp3");
        outputs.put("bass_midi", "file:///tmp/bass.mid");

        List<ScoreResultRequest> results = JobOutputsScoreResultSync.toScoreResultRequests(
                42L,
                outputs,
                "https://cdn.example.com/thumb.png"
        );

        assertThat(results).hasSize(6);
        assertThat(results).extracting(ScoreResultRequest::partType)
                .containsExactly(
                        "BASS",
                        "DRUMS",
                        "FULL_SCORE",
                        "GUITAR2",
                        "GUITAR1",
                        "PIANO"
                );
        assertThat(results.get(0).fileName()).isEqualTo("bass.musicxml");
        assertThat(results.get(0).thumbnailUrl()).isEqualTo("https://cdn.example.com/thumb.png");
    }
}
