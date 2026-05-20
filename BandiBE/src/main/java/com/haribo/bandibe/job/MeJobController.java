package com.haribo.bandibe.job;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.job.service.MusicJobService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * nginx가 {@code /api/**} 를 BE로내므로 stem 스트리밍은 Next가 아닌 여기서 제공합니다.
 * {@code /api/me/...} 와 {@code /api/v1/me/...} 를 모두 허용합니다.
 */
@RequiredArgsConstructor
@RestController
public class MeJobController {

    private final MusicJobService musicJobService;

    @GetMapping({
            "/api/v1/me/jobs/{jobId}/stem-audio",
            "/api/me/jobs/{jobId}/stem-audio"
    })
    public ResponseEntity<byte[]> streamStemAudio(
            @PathVariable Long jobId,
            @RequestParam(required = false) String outputKey,
            @RequestParam(required = false) String partType,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        S3ObjectContent content = musicJobService.loadStemAudioForJob(jobId, outputKey, partType);
        MediaType mediaType = MediaType.parseMediaType(content.contentType());

        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .cacheControl(CacheControl.noStore())
                .body(content.bytes());
    }
}
