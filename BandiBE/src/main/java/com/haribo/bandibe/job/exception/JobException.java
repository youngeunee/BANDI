package com.haribo.bandibe.job.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class JobException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    public JobException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
