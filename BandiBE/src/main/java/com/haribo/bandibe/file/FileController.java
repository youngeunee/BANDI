package com.haribo.bandibe.file;

import com.haribo.bandibe.file.dto.FileFinalizeRequest;
import com.haribo.bandibe.file.dto.FilePresignRequest;
import com.haribo.bandibe.file.dto.FilePresignResponse;
import com.haribo.bandibe.file.dto.FileUploadResponse;
import com.haribo.bandibe.file.service.S3PresignedFileService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/files")
public class FileController {

    private final S3PresignedFileService s3PresignedFileService;

    @PostMapping("/presign")
    public ResponseEntity<FilePresignResponse> createPresignUrl(@RequestBody FilePresignRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(s3PresignedFileService.createPresignUrl(request));
    }

    @PostMapping("/complete")
    public ResponseEntity<FileUploadResponse> completeUpload(@RequestBody FileFinalizeRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(s3PresignedFileService.completeUpload(request));
    }
}
