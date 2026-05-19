package com.haribo.bandibe.job.support;

import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobOutputPdfResolverTest {

    @Test
    void resolvesSiblingPdfFromMusicxmlUrl() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_musicxml", "https://cdn.example.com/bass.musicxml");
        outputs.put("bass_pdf", "https://cdn.example.com/bass.pdf");

        assertThat(JobOutputPdfResolver.resolvePdfUrl(outputs.get("bass_musicxml"), outputs, "BASS"))
                .isEqualTo("https://cdn.example.com/bass.pdf");
    }

    @Test
    void resolvePdfUrlByOutputKeyRejectsMusicxmlUrlForPdfKey() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("bass_pdf", "https://cdn.example.com/bass.musicxml");

        assertThat(JobOutputPdfResolver.resolvePdfUrlByOutputKey(outputs, "bass_pdf")).isNull();
    }

    @Test
    void resolvePdfUrlByOutputKeyAcceptsPdfKeyWithoutPdfSuffixInUrl() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("drums_pdf", "https://cdn.example.com/bandi/25/자처_drums");

        assertThat(JobOutputPdfResolver.resolvePdfUrlByOutputKey(outputs, "drums_pdf"))
                .isEqualTo("https://cdn.example.com/bandi/25/자처_drums");
    }

    @Test
    void looksLikePdfRejectsMp3AndZip() {
        assertThat(JobOutputPdfResolver.looksLikePdf("https://cdn.example.com/a.mp3")).isFalse();
        assertThat(JobOutputPdfResolver.looksLikePdf("https://cdn.example.com/a.zip")).isFalse();
        assertThat(JobOutputPdfResolver.looksLikePdf("https://cdn.example.com/a.pdf")).isTrue();
    }

    @Test
    void detectsPdfMagicBytes() {
        assertThat(JobOutputPdfResolver.isPdfBytes(new byte[] {'%', 'P', 'D', 'F', '-'})).isTrue();
        assertThat(JobOutputPdfResolver.isPdfBytes("<?xml".getBytes())).isFalse();
    }
}
