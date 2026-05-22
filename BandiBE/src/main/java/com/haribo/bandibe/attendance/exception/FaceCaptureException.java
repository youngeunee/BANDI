package com.haribo.bandibe.attendance.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class FaceCaptureException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    public FaceCaptureException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
