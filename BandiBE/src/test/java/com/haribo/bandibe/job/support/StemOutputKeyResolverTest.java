package com.haribo.bandibe.job.support;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

class StemOutputKeyResolverTest {

    @Test
    void mapsVocalMelodyPdfToStemVocals() {
        Map<String, String> outputs = Map.of(
                "vocal_melody_pdf", "https://cdn.example.com/vocal.pdf",
                "stem_vocals", "https://cdn.example.com/stems/vocals.wav"
        );

        var candidates = StemOutputKeyResolver.resolveCandidates("vocal_melody_pdf", "VOCAL");
        assertThat(StemOutputKeyResolver.pickStemUrl(outputs, candidates))
                .isEqualTo("https://cdn.example.com/stems/vocals.wav");
    }

    @Test
    void fullScorePdfHasNoStemCandidates() {
        assertThat(StemOutputKeyResolver.resolveCandidates("full_score_pdf", null)).isEmpty();
    }
}
