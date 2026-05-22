from __future__ import annotations

from pathlib import Path
from typing import Union

import torch
import torch.nn as nn
from PIL import Image

# Multiple prompts per class → averaged embeddings → 더 안정적인 제로샷 성능
_LABELS: dict[str, list[str]] = {
    "guitar":  [
        "a person playing guitar",
        "someone holding a guitar",
        "a guitarist performing",
    ],
    "piano":   [
        "a person playing piano",
        "someone sitting at a piano keyboard",
        "a pianist",
    ],
    "drums":   [
        "a person playing drums",
        "a drummer holding drumsticks",
        "someone sitting at a drum kit",
    ],
    "bass":    [
        "a person playing bass guitar",
        "a bassist",
        "someone holding a bass guitar",
    ],
    "violin":  [
        "a person playing violin",
        "a violinist",
        "someone holding a violin and bow",
    ],
    "none":    [
        "a person with no instrument",
        "a person standing empty handed",
        "no musical instrument visible",
    ],
}

LABEL_KO: dict[str, str] = {
    "guitar": "기타",
    "piano":  "피아노",
    "drums":  "드럼",
    "bass":   "베이스",
    "violin": "바이올린",
    "none":   "악기 없음",
}


class InstrumentClassifier:
    def __init__(
        self,
        model_name: str = "ViT-B-32",
        pretrained: str = "openai",
        device: str | None = None,
    ) -> None:
        self._model_name = model_name
        self._pretrained = pretrained
        self._device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self._model = None
        self._preprocess = None
        self._text_features: torch.Tensor | None = None
        self._label_names: list[str] = []

    def _load(self) -> None:
        if self._model is not None:
            return

        try:
            import open_clip
        except ImportError:
            raise SystemExit("open_clip 설치 필요: pip install open-clip-torch")

        print(f"[bandi_instrument] CLIP 모델 로딩: {self._model_name} ({self._pretrained}) on {self._device}")
        model, _, preprocess = open_clip.create_model_and_transforms(
            self._model_name, pretrained=self._pretrained
        )
        model = model.eval().to(self._device)
        tokenizer = open_clip.get_tokenizer(self._model_name)

        label_names = list(_LABELS.keys())
        all_features: list[torch.Tensor] = []
        for label in label_names:
            prompts = _LABELS[label]
            tokens = tokenizer(prompts).to(self._device)
            with torch.no_grad():
                feats = model.encode_text(tokens)
                feats = feats / feats.norm(dim=-1, keepdim=True)
                feats = feats.mean(dim=0)
                feats = feats / feats.norm()
            all_features.append(feats)

        self._model = model
        self._preprocess = preprocess
        self._text_features = torch.stack(all_features)  # (n_classes, embed_dim)
        self._label_names = label_names

    def _encode_image(self, image: Image.Image) -> torch.Tensor:
        img_tensor = self._preprocess(image).unsqueeze(0).to(self._device)
        with torch.no_grad():
            feats = self._model.encode_image(img_tensor)
            feats = feats / feats.norm(dim=-1, keepdim=True)
        return feats

    def classify(self, image: Union[str, Path, Image.Image]) -> tuple[str, float]:
        """최고 확률 레이블과 확률값 반환."""
        scores = self.classify_all(image)
        best = max(scores, key=scores.get)
        return best, scores[best]

    def classify_all(self, image: Union[str, Path, Image.Image]) -> dict[str, float]:
        """모든 레이블의 확률 딕셔너리 반환."""
        self._load()
        if not isinstance(image, Image.Image):
            image = Image.open(str(image)).convert("RGB")

        img_features = self._encode_image(image)

        if hasattr(self, "_head"):
            # 파인튜닝 모드: linear head 사용
            with torch.no_grad():
                probs = self._head(img_features).squeeze(0).softmax(dim=0)
        else:
            # 제로샷 모드: 텍스트-이미지 유사도 사용
            with torch.no_grad():
                logits = (img_features @ self._text_features.T).squeeze(0)
                probs = logits.softmax(dim=0)

        return {label: float(prob) for label, prob in zip(self._label_names, probs)}

    @classmethod
    def from_checkpoint(cls, checkpoint_path: str, device: str | None = None) -> "InstrumentClassifier":
        """파인튜닝된 체크포인트로부터 분류기 로드."""
        ckpt = torch.load(checkpoint_path, map_location="cpu")
        inst = cls(
            model_name=ckpt["model_name"],
            pretrained=ckpt["pretrained"],
            device=device,
        )
        inst._load()

        if ckpt.get("mode") == "full" and "clip_state_dict" in ckpt:
            inst._model.load_state_dict(ckpt["clip_state_dict"])

        head_w = ckpt["head_state_dict"]["weight"]
        embed_dim, n_classes = head_w.shape[1], head_w.shape[0]
        head = nn.Linear(embed_dim, n_classes).to(inst._device)
        head.load_state_dict(ckpt["head_state_dict"])
        head.eval()

        inst._head = head
        inst._label_names = ckpt["label_names"]
        print(f"[bandi_instrument] 체크포인트 로드: {checkpoint_path} (mode={ckpt.get('mode')})")
        return inst
