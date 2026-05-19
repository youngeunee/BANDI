package com.haribo.bandibe.job.support;

import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobOutputsCodecTest {

    @Test
    void mergeJobOutputsPreservesExistingStemsWhenStemUrlsMissing() {
        Map<String, String> existing = new LinkedHashMap<>();
        existing.put("bass_pdf", "https://cdn.example.com/bass.pdf");
        existing.put("stem_bass", "https://cdn.example.com/stems/bass.wav");
        existing.put("stem_drums", "https://cdn.example.com/stems/drums.wav");

        Map<String, String> latest = Map.of(
                "bass_pdf", "https://cdn.example.com/bass-v2.pdf",
                "drums_pdf", "https://cdn.example.com/drums.pdf"
        );

        Map<String, String> merged = JobOutputsCodec.mergeJobOutputs(existing, latest, null);

        assertThat(merged.get("stem_bass")).isEqualTo("https://cdn.example.com/stems/bass.wav");
        assertThat(merged.get("stem_drums")).isEqualTo("https://cdn.example.com/stems/drums.wav");
        assertThat(merged.get("bass_pdf")).isEqualTo("https://cdn.example.com/bass-v2.pdf");
        assertThat(merged.get("drums_pdf")).isEqualTo("https://cdn.example.com/drums.pdf");
    }

    @Test
    void mergeJobOutputsAddsStemsFromStemUrls() {
        Map<String, String> stemUrls = Map.of(
                "drums", "https://cdn.example.com/stems/drums.wav",
                "bass", "https://cdn.example.com/stems/bass.wav"
        );

        Map<String, String> merged = JobOutputsCodec.mergeJobOutputs(
                Map.of(),
                Map.of("drums_pdf", "https://cdn.example.com/drums.pdf"),
                stemUrls
        );

        assertThat(merged.get("stem_drums")).isEqualTo("https://cdn.example.com/stems/drums.wav");
        assertThat(merged.get("stem_bass")).isEqualTo("https://cdn.example.com/stems/bass.wav");
    }
}
