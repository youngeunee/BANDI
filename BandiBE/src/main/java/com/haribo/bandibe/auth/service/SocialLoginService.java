package com.haribo.bandibe.auth.service;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;
import com.haribo.bandibe.auth.repository.UserRepository;
import com.haribo.bandibe.login.google.dto.GoogleUserInfo;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class SocialLoginService {

    private final UserRepository userRepository;

    @Transactional
    public User loginOrSignup(GoogleUserInfo googleUserInfo) {
        return userRepository.findByProviderAndProviderUserId(AuthProvider.GOOGLE, googleUserInfo.id())
                .map(user -> {
                    user.updateProfile(googleUserInfo.email(), googleUserInfo.name(), googleUserInfo.picture());
                    return user;
                })
                .orElseGet(() -> userRepository.save(User.social(
                        AuthProvider.GOOGLE,
                        googleUserInfo.id(),
                        googleUserInfo.email(),
                        googleUserInfo.name(),
                        googleUserInfo.picture()
                )));
    }
}
