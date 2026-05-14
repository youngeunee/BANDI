package com.haribo.bandibe.auth.repository;

import com.haribo.bandibe.auth.domain.AuthProvider;
import com.haribo.bandibe.auth.domain.User;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByProviderAndProviderUserId(AuthProvider provider, String providerUserId);
}
