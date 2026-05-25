package com.haribo.bandibe.attendance.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Lob;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.LocalDateTime;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
@Entity
@Table(name = "face_embeddings")
public class FaceEmbedding {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "face_capture_id")
    private FaceCapture faceCapture;

    @Lob
    @Column(name = "embedding_json", nullable = false)
    private String embeddingJson;

    @Column(nullable = false)
    private int dimension;

    @Column(nullable = false)
    private boolean active = true;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    private FaceEmbedding(Long userId, FaceCapture faceCapture, String embeddingJson, int dimension) {
        this.userId = userId;
        this.faceCapture = faceCapture;
        this.embeddingJson = embeddingJson;
        this.dimension = dimension;
    }

    public static FaceEmbedding of(Long userId, FaceCapture faceCapture, String embeddingJson, int dimension) {
        return new FaceEmbedding(userId, faceCapture, embeddingJson, dimension);
    }

    public void deactivate() {
        this.active = false;
    }

    @PrePersist
    void prePersist() {
        this.createdAt = LocalDateTime.now();
    }
}
