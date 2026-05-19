package com.haribo.bandibe.score;

import com.haribo.bandibe.auth.security.UserPrincipal;
import com.haribo.bandibe.score.dto.DownloadedScoreResponse;
import com.haribo.bandibe.score.dto.FavoriteScoreResponse;
import com.haribo.bandibe.file.dto.S3ObjectContent;
import com.haribo.bandibe.score.service.ScoreDownloadHistoryService;
import java.net.URI;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/me/scores")
public class ScoreController {

    private final ScoreDownloadHistoryService scoreDownloadHistoryService;

    @GetMapping
    public List<DownloadedScoreResponse> findMine(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        return scoreDownloadHistoryService.findMine(principal);
    }

    @GetMapping("/favorites")
    public List<DownloadedScoreResponse> findFavorites(@AuthenticationPrincipal UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        return scoreDownloadHistoryService.findFavorites(principal);
    }

    @PutMapping("/{scoreId}/favorite")
    public FavoriteScoreResponse markFavorite(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return scoreDownloadHistoryService.markFavorite(principal, scoreId);
    }

    @DeleteMapping("/{scoreId}/favorite")
    public FavoriteScoreResponse unmarkFavorite(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return scoreDownloadHistoryService.unmarkFavorite(principal, scoreId);
    }

    @DeleteMapping("/{scoreId}")
    public ResponseEntity<Void> delete(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        scoreDownloadHistoryService.delete(principal, scoreId);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/jobs/{jobId}")
    public ResponseEntity<Void> deleteByJob(
            @PathVariable Long jobId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        scoreDownloadHistoryService.deleteByJob(principal, jobId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{scoreId}/download")
    public ResponseEntity<Void> download(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.status(HttpStatus.FOUND)
                .location(URI.create(scoreDownloadHistoryService.createDownloadUrl(principal, scoreId)))
                .build();
    }

    /**
     * pdf.js용 — S3 PDF 바이트를 same-origin API로 스트리밍합니다 (302→S3/CORS 회피).
     */
    @GetMapping("/{scoreId}/pdf")
    public ResponseEntity<byte[]> viewPdf(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }

        S3ObjectContent content = scoreDownloadHistoryService.loadPdfForViewer(principal, scoreId);
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .cacheControl(CacheControl.noStore())
                .body(content.bytes());
    }

    @GetMapping("/{scoreId}/thumbnail")
    public ResponseEntity<Void> thumbnail(
            @PathVariable Long scoreId,
            @AuthenticationPrincipal UserPrincipal principal
    ) {
        return ResponseEntity.status(HttpStatus.FOUND)
                .location(URI.create(scoreDownloadHistoryService.createThumbnailUrl(principal, scoreId)))
                .build();
    }
}
