package com.haribo.bandibe.job.support;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class JobSourceKeyResolverTest {

    @Test
    void resolveSourceKeyUsesYoutubeVideoId() {
        String url = "https://www.youtube.com/watch?v=abc123&list=PLtest";
        assertThat(JobSourceKeyResolver.normalizeJobUrl(url))
                .isEqualTo("https://www.youtube.com/watch?v=abc123");
        assertThat(JobSourceKeyResolver.resolveSourceKey(url)).isEqualTo("yt:abc123");
    }

    @Test
    void resolveSourceKeyUsesNormalizedUrlForNonYoutube() {
        String url = "https://example.com/track/1";
        assertThat(JobSourceKeyResolver.resolveSourceKey(url)).isEqualTo("url:https://example.com/track/1");
    }
}
