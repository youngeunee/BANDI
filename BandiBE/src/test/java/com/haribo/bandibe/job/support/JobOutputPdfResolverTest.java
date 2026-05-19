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
    void detectsPdfMagicBytes() {
        assertThat(JobOutputPdfResolver.isPdfBytes(new byte[] {'%', 'P', 'D', 'F', '-'})).isTrue();
        assertThat(JobOutputPdfResolver.isPdfBytes("<?xml".getBytes())).isFalse();
    }
}
