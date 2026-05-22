package com.haribo.bandibe.attendance;

import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import com.haribo.bandibe.attendance.dto.FaceCaptureResponse;
import com.haribo.bandibe.attendance.service.FaceCaptureStorageService;
import com.haribo.bandibe.auth.security.UserPrincipal;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/attendance/sessions/{sessionId}")
@RequiredArgsConstructor
public class AttendanceSessionController {

    private static final double STUB_VERIFY_SCORE = 0.92;

    private final FaceCaptureStorageService faceCaptureStorageService;

    @PostMapping(value = "/check-in", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FaceCaptureResponse> checkIn(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable String sessionId,
            @RequestPart("image") MultipartFile image,
            @RequestParam(value = "captureWidth", required = false) Integer captureWidth,
            @RequestParam(value = "captureHeight", required = false) Integer captureHeight
    ) {
        Long userId = requireUserId(principal);
        return ResponseEntity.status(HttpStatus.CREATED).body(faceCaptureStorageService.save(
                userId,
                FaceCapturePurpose.CHECK_IN,
                sessionId,
                image,
                captureWidth,
                captureHeight,
                STUB_VERIFY_SCORE,
                FaceCaptureResponse.FaceCaptureExtras.checkIn()
        ));
    }

    @PostMapping(value = "/performance", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FaceCaptureResponse> performance(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable String sessionId,
            @RequestPart("image") MultipartFile image,
            @RequestParam(value = "captureWidth", required = false) Integer captureWidth,
            @RequestParam(value = "captureHeight", required = false) Integer captureHeight
    ) {
        Long userId = requireUserId(principal);
        return ResponseEntity.status(HttpStatus.CREATED).body(faceCaptureStorageService.save(
                userId,
                FaceCapturePurpose.PERFORMANCE,
                sessionId,
                image,
                captureWidth,
                captureHeight,
                STUB_VERIFY_SCORE,
                FaceCaptureResponse.FaceCaptureExtras.performance()
        ));
    }

    private Long requireUserId(UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }
        return principal.getId();
    }
}
