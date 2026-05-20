package com.haribo.bandibe.job.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class JobOutputPdfVerifierTest {

    private static final byte[] PDF_BYTES = new byte[] {'%', 'P', 'D', 'F', '-', '1', '.', '4'};
    private static final byte[] XML_BYTES = "<?xml version=\"1.0\"?>".getBytes();

    @Mock
    private S3PresignedFileService s3PresignedFileService;

    private JobOutputPdfVerifier verifier;

    @BeforeEach
    void setUp() {
        verifier = new JobOutputPdfVerifier(s3PresignedFileService);
    }

    @Test
    void isPdfDownloadOutputRejectsMusicxmlBytesEvenWhenPdfKeyAndExtensionlessUrl() {
        String url = "https://cdn.example.com/bandi/job-99/My_Song_guitar_melody";
        when(s3PresignedFileService.fetchObject(url)).thenReturn(new S3ObjectContent(XML_BYTES, "application/xml"));

        assertThat(verifier.isPdfDownloadOutput("guitar_melody_pdf", url)).isFalse();
    }

    @Test
    void isPdfDownloadOutputAcceptsPdfBytesForExtensionlessUrl() {
        String url = "https://cdn.example.com/bandi/job-99/My_Song_bass";
        when(s3PresignedFileService.fetchObject(url)).thenReturn(new S3ObjectContent(PDF_BYTES, "application/pdf"));

        assertThat(verifier.isPdfDownloadOutput("bass_pdf", url)).isTrue();
    }

    @Test
    void resolveVerifiedPrimaryPdfUrlSkipsNonPdfEntries() {
        Map<String, String> outputs = new LinkedHashMap<>();
        outputs.put("guitar_melody_pdf", "https://cdn.example.com/guitar");
        outputs.put("bass_pdf", "https://cdn.example.com/bass");

        when(s3PresignedFileService.fetchObject("https://cdn.example.com/guitar"))
                .thenReturn(new S3ObjectContent(XML_BYTES, "application/xml"));
        when(s3PresignedFileService.fetchObject("https://cdn.example.com/bass"))
                .thenReturn(new S3ObjectContent(PDF_BYTES, "application/pdf"));

        assertThat(verifier.resolveVerifiedPrimaryPdfUrl(null, outputs))
                .contains("https://cdn.example.com/bass");
    }

    @Test
    void containsPdfBytesReturnsFalseWhenFetchFails() {
        when(s3PresignedFileService.fetchObject(anyString())).thenThrow(new RuntimeException("S3 down"));

        assertThat(verifier.containsPdfBytes("https://cdn.example.com/missing")).isFalse();
    }

    @Test
    void containsPdfBytesRejectsMusicXmlMagic() {
        when(s3PresignedFileService.fetchObject(anyString()))
                .thenReturn(new S3ObjectContent(XML_BYTES, "application/xml"));

        assertThat(verifier.containsPdfBytes("https://cdn.example.com/score")).isFalse();
    }
}
