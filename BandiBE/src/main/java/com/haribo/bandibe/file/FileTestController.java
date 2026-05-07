package com.haribo.bandibe.file;

import com.haribo.bandibe.file.dto.TestResourceInfoResponse;
import com.haribo.bandibe.file.dto.TestResourceUploadRequest;
import com.haribo.bandibe.file.dto.TestResourceUploadResponse;
import com.haribo.bandibe.file.service.FileTestService;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Profile("dev")
@RequiredArgsConstructor
@RestController
@RequestMapping("/api/v1/files/test")
public class FileTestController {

    private final FileTestService fileTestService;

    @GetMapping("/resources")
    public ResponseEntity<List<TestResourceInfoResponse>> listResources() {
        return ResponseEntity.ok(fileTestService.listResources());
    }

    @PostMapping("/resource-upload")
    public ResponseEntity<TestResourceUploadResponse> uploadResource(@RequestBody TestResourceUploadRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(fileTestService.uploadResource(request));
    }
}
