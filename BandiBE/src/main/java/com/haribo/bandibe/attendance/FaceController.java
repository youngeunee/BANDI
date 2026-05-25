package com.haribo.bandibe.attendance;

import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import com.haribo.bandibe.attendance.dto.FaceCaptureResponse;
import com.haribo.bandibe.attendance.service.FaceCaptureStorageService;
import com.haribo.bandibe.attendance.service.FaceEmbeddingService;
import com.haribo.bandibe.auth.security.UserPrincipal;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/face")
@RequiredArgsConstructor
public class FaceController {

    private static final double STUB_VERIFY_SCORE = 0.92;

    private final FaceCaptureStorageService faceCaptureStorageService;
    private final FaceEmbeddingService faceEmbeddingService;

    @PostMapping(value = "/enroll", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FaceCaptureResponse> enroll(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestPart("image") MultipartFile image,
            @RequestParam(value = "captureWidth", required = false) Integer captureWidth,
            @RequestParam(value = "captureHeight", required = false) Integer captureHeight
    ) {
        Long userId = requireUserId(principal);
        FaceCaptureResponse response = faceCaptureStorageService.save(
                userId,
                FaceCapturePurpose.ENROLL,
                null,
                image,
                captureWidth,
                captureHeight,
                null,
                FaceCaptureResponse.FaceCaptureExtras.enroll()
        );
        faceEmbeddingService.saveEnrollmentEmbedding(userId, response.captureId(), image);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping(value = "/re-enroll", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FaceCaptureResponse> reEnroll(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestPart("image") MultipartFile image,
            @RequestParam(value = "captureWidth", required = false) Integer captureWidth,
            @RequestParam(value = "captureHeight", required = false) Integer captureHeight
    ) {
        Long userId = requireUserId(principal);
        FaceCaptureResponse response = faceCaptureStorageService.save(
                userId,
                FaceCapturePurpose.RE_ENROLL,
                null,
                image,
                captureWidth,
                captureHeight,
                null,
                FaceCaptureResponse.FaceCaptureExtras.reEnroll()
        );
        faceEmbeddingService.saveEnrollmentEmbedding(userId, response.captureId(), image);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping(value = "/verify", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<FaceCaptureResponse> verify(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestPart("image") MultipartFile image,
            @RequestParam(value = "sessionId", required = false) String sessionId,
            @RequestParam(value = "captureWidth", required = false) Integer captureWidth,
            @RequestParam(value = "captureHeight", required = false) Integer captureHeight
    ) {
        Long userId = requireUserId(principal);
        return ResponseEntity.ok(faceCaptureStorageService.save(
                userId,
                FaceCapturePurpose.VERIFY,
                sessionId,
                image,
                captureWidth,
                captureHeight,
                STUB_VERIFY_SCORE,
                FaceCaptureResponse.FaceCaptureExtras.verify(STUB_VERIFY_SCORE)
        ));
    }

    private Long requireUserId(UserPrincipal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Login is required.");
        }
        return principal.getId();
    }
}
