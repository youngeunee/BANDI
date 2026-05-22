package com.haribo.bandibe.attendance.dto;

import com.haribo.bandibe.attendance.domain.FaceCapture;
import com.haribo.bandibe.attendance.domain.FaceCapturePurpose;
import java.time.LocalDateTime;

public record FaceCaptureResponse(
        boolean ok,
        Long captureId,
        Long userId,
        FaceCapturePurpose purpose,
        String sessionId,
        long receivedBytes,
        String imageType,
        Integer captureWidth,
        Integer captureHeight,
        String imageUrl,
        LocalDateTime capturedAt,
        Double score,
        Boolean enrolled,
        String checkedInAt,
        String performanceStartedAt,
        String message
) {

    public static FaceCaptureResponse from(FaceCapture capture, String imageUrl, FaceCaptureExtras extras) {
        return new FaceCaptureResponse(
                true,
                capture.getId(),
                capture.getUserId(),
                capture.getPurpose(),
                capture.getSessionId(),
                capture.getSizeBytes(),
                capture.getContentType(),
                capture.getCaptureWidth(),
                capture.getCaptureHeight(),
                imageUrl,
                capture.getCreatedAt(),
                extras.score(),
                extras.enrolled(),
                extras.checkedInAt(),
                extras.performanceStartedAt(),
                extras.message()
        );
    }

    public record FaceCaptureExtras(
            Double score,
            Boolean enrolled,
            String checkedInAt,
            String performanceStartedAt,
            String message
    ) {
        public static FaceCaptureExtras enroll() {
            return new FaceCaptureExtras(null, true, null, null, "얼굴 등록이 완료되었습니다.");
        }

        public static FaceCaptureExtras reEnroll() {
            return new FaceCaptureExtras(null, true, null, null, "얼굴 재등록이 완료되었습니다.");
        }

        public static FaceCaptureExtras verify(Double score) {
            return new FaceCaptureExtras(score, null, null, null, "얼굴 인증에 성공했습니다.");
        }

        public static FaceCaptureExtras checkIn() {
            return new FaceCaptureExtras(null, null, LocalDateTime.now().toString(), null, "출석이 기록되었습니다.");
        }

        public static FaceCaptureExtras performance() {
            return new FaceCaptureExtras(null, null, null, LocalDateTime.now().toString(), "연주자 확인이 완료되었습니다.");
        }
    }
}
