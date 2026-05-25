package com.haribo.bandibe.auth.service;

import com.haribo.bandibe.attendance.service.FaceEmbeddingService;
import com.haribo.bandibe.auth.domain.User;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

@Service
@RequiredArgsConstructor
public class FaceLoginService {

    private final FaceEmbeddingService faceEmbeddingService;

    public User login(MultipartFile image) {
        return faceEmbeddingService.identify(image);
    }
}
