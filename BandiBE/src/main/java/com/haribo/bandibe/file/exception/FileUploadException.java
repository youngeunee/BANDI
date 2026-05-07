package com.haribo.bandibe.file.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class FileUploadException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    public FileUploadException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
