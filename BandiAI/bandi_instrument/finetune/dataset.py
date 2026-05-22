from __future__ import annotations

import random
from pathlib import Path
from typing import Callable

import torch
from PIL import Image
from torch.utils.data import Dataset

_IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


class InstrumentDataset(Dataset):
    def __init__(
        self,
        root: str | Path,
        split: str = "train",
        val_ratio: float = 0.2,
        transform: Callable | None = None,
        seed: int = 42,
    ) -> None:
        root = Path(root)
        label_dirs = sorted(d for d in root.iterdir() if d.is_dir())
        if not label_dirs:
            raise ValueError(f"데이터 없음: {root}")

        self.label_names: list[str] = [d.name for d in label_dirs]
        self.label_to_idx: dict[str, int] = {name: i for i, name in enumerate(self.label_names)}
        self.transform = transform

        all_samples: list[tuple[Path, int]] = []
        for label_dir in label_dirs:
            idx = self.label_to_idx[label_dir.name]
            for path in label_dir.iterdir():
                if path.suffix.lower() in _IMG_EXTS:
                    all_samples.append((path, idx))

        rng = random.Random(seed)
        rng.shuffle(all_samples)
        n_val = int(len(all_samples) * val_ratio)

        self.samples = all_samples[:n_val] if split == "val" else all_samples[n_val:]

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, int]:
        path, label_idx = self.samples[idx]
        image = Image.open(path).convert("RGB")
        if self.transform:
            image = self.transform(image)
        return image, label_idx
