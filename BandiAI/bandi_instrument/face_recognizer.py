"""
얼굴 등록 및 동일인 확인.

설치:
    pip install insightface onnxruntime-gpu   # GPU
    pip install insightface onnxruntime        # CPU only
"""
from __future__ import annotations

import pickle
from pathlib import Path
from typing import Union

import numpy as np
from PIL import Image


class FaceRecognizer:
    def __init__(self, model_pack: str = "buffalo_l", gpu: bool | None = None) -> None:
        import torch
        self._gpu = gpu if gpu is not None else torch.cuda.is_available()
        self._ctx_id = 0 if self._gpu else -1
        self._model_pack = model_pack
        self._app = None
        # name -> (embedding_sum, count) — 여러 장 등록 시 running mean
        self._raw: dict[str, tuple[np.ndarray, int]] = {}

    def _load(self) -> None:
        if self._app is not None:
            return
        try:
            from insightface.app import FaceAnalysis
        except ImportError:
            raise SystemExit(
                "insightface 설치 필요:\n"
                "  GPU: pip install insightface onnxruntime-gpu\n"
                "  CPU: pip install insightface onnxruntime"
            )
        print(f"[face_recognizer] 모델 로딩: {self._model_pack} (ctx_id={self._ctx_id})")
        self._app = FaceAnalysis(
            name=self._model_pack,
            allowed_modules=["detection", "recognition"],
        )
        self._app.prepare(ctx_id=self._ctx_id, det_size=(640, 640))

    def _to_bgr(self, image: Union[str, Path, Image.Image]) -> np.ndarray:
        import cv2
        if isinstance(image, (str, Path)):
            arr = cv2.imread(str(image))
            if arr is None:
                raise FileNotFoundError(f"이미지를 열 수 없음: {image}")
            return arr
        arr = np.array(image.convert("RGB"))
        return cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)

    def _get_embedding(self, image: Union[str, Path, Image.Image]) -> np.ndarray | None:
        """얼굴 감지 후 정규화된 임베딩 반환. 얼굴 없으면 None."""
        self._load()
        arr = self._to_bgr(image)
        faces = self._app.get(arr)
        if not faces:
            return None
        # 이미지 내 가장 큰 얼굴 선택
        largest = max(faces, key=lambda f: (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]))
        emb = largest.embedding.astype(np.float32)
        return emb / np.linalg.norm(emb)

    def _profile_embedding(self, name: str) -> np.ndarray:
        """저장된 running sum → 정규화된 mean embedding."""
        s, n = self._raw[name]
        mean = s / n
        return mean / np.linalg.norm(mean)

    # ── 등록 ──────────────────────────────────────────────

    def enroll(self, name: str, image: Union[str, Path, Image.Image]) -> bool:
        """
        사람 등록. 여러 장 호출할수록 더 정확해짐.
        Returns: 얼굴 감지 성공 여부
        """
        emb = self._get_embedding(image)
        if emb is None:
            print(f"[enroll] 얼굴 감지 실패 — {name}")
            return False

        if name in self._raw:
            s, n = self._raw[name]
            self._raw[name] = (s + emb, n + 1)
        else:
            self._raw[name] = (emb.copy(), 1)

        count = self._raw[name][1]
        print(f"[enroll] '{name}' 등록 ({count}번째 이미지)")
        return True

    def remove(self, name: str) -> None:
        self._raw.pop(name, None)
        print(f"[enroll] '{name}' 삭제")

    # ── 인식 ──────────────────────────────────────────────

    def verify(
        self,
        image: Union[str, Path, Image.Image],
        threshold: float = 0.4,
    ) -> tuple[str | None, float]:
        """
        이미지에서 얼굴을 찾아 등록된 사람과 비교.
        Returns: (일치한 이름 or None, 유사도 0~1)
        """
        if not self._raw:
            return None, 0.0

        emb = self._get_embedding(image)
        if emb is None:
            return None, 0.0

        best_name, best_sim = None, -1.0
        for name in self._raw:
            sim = float(np.dot(emb, self._profile_embedding(name)))
            if sim > best_sim:
                best_sim = sim
                best_name = name

        if best_sim >= threshold:
            return best_name, best_sim
        return None, best_sim

    def verify_all(
        self,
        image: Union[str, Path, Image.Image],
    ) -> dict[str, float]:
        """등록된 모든 사람에 대한 유사도 반환."""
        if not self._raw:
            return {}
        emb = self._get_embedding(image)
        if emb is None:
            return {}
        return {name: float(np.dot(emb, self._profile_embedding(name))) for name in self._raw}

    def compare(
        self,
        image1: Union[str, Path, Image.Image],
        image2: Union[str, Path, Image.Image],
        threshold: float = 0.4,
    ) -> tuple[bool, float]:
        """두 이미지의 얼굴 유사도 직접 비교. enroll 없이 사용."""
        emb1 = self._get_embedding(image1)
        emb2 = self._get_embedding(image2)
        if emb1 is None or emb2 is None:
            return False, 0.0
        similarity = float(np.dot(emb1, emb2))
        return similarity >= threshold, similarity

    # ── 저장/로드 ─────────────────────────────────────────

    def save(self, path: str) -> None:
        with open(path, "wb") as f:
            pickle.dump(self._raw, f)
        print(f"프로파일 저장: {path} ({len(self._raw)}명)")

    def load(self, path: str) -> None:
        with open(path, "rb") as f:
            self._raw = pickle.load(f)
        print(f"프로파일 로드: {path} ({len(self._raw)}명)")

    @property
    def enrolled_names(self) -> list[str]:
        return list(self._raw.keys())
