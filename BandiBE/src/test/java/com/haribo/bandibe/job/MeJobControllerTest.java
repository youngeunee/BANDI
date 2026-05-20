package com.haribo.bandibe.job;

import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.job.service.MusicJobService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

@ExtendWith(MockitoExtension.class)
class MeJobControllerTest {

    @Mock
    private MusicJobService musicJobService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new MeJobController(musicJobService))
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .build();
        User user = User.social(AuthProvider.GOOGLE, "google-test", "t@example.com", "tester", null);
        ReflectionTestUtils.setField(user, "id", 1L);
        UserPrincipal principal = new UserPrincipal(user);
        SecurityContextHolder.getContext()
                .setAuthentication(new UsernamePasswordAuthenticationToken(principal, null, principal.getAuthorities()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void streamStemAudioOnLegacyApiMePath() throws Exception {
        byte[] wav = new byte[] {0x52, 0x49, 0x46, 0x46};
        when(musicJobService.loadStemAudioForJob(eq(118L), eq("vocal_melody_pdf"), eq("VOCAL")))
                .thenReturn(new S3ObjectContent(wav, "audio/wav"));

        mockMvc.perform(get("/api/me/jobs/118/stem-audio")
                        .param("outputKey", "vocal_melody_pdf")
                        .param("partType", "VOCAL"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "audio/wav"))
                .andExpect(content().bytes(wav));
    }

    @Test
    void streamStemAudioOnV1Path() throws Exception {
        when(musicJobService.loadStemAudioForJob(eq(1L), eq("bass_pdf"), eq("BASS")))
                .thenReturn(new S3ObjectContent(new byte[] {1}, "audio/wav"));

        mockMvc.perform(get("/api/v1/me/jobs/1/stem-audio")
                        .param("outputKey", "bass_pdf")
                        .param("partType", "BASS"))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.parseMediaType("audio/wav")));
    }
}
