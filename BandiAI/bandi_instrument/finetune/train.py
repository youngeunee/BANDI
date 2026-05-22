"""
CLIP 기반 악기 분류기 파인튜닝.

[Linear probe] CLIP frozen, 분류 헤드만 학습 (기본, 빠름):
    python -m bandi_instrument.finetune.train --data_dir ./data

[Full fine-tune] CLIP 전체 학습 (더 정확, 느림):
    python -m bandi_instrument.finetune.train --data_dir ./data --full

학습된 체크포인트로 분류:
    from bandi_instrument.classifier import InstrumentClassifier
    clf = InstrumentClassifier.from_checkpoint("bandi_instrument.pt")
    label, prob = clf.classify("photo.jpg")
"""
from __future__ import annotations

import argparse
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader

from torchvision import transforms

from bandi_instrument.finetune.dataset import InstrumentDataset

# CLIP ViT 계열 공통 정규화 값
_CLIP_NORMALIZE = transforms.Normalize(
    mean=(0.48145466, 0.4578275, 0.40821073),
    std=(0.26862954, 0.26130258, 0.27577711),
)

def _make_train_transform(image_size: int = 224) -> transforms.Compose:
    """학습용 augmentation. CLIP normalize는 동일하게 유지."""
    return transforms.Compose([
        transforms.RandomResizedCrop(image_size, scale=(0.7, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.1),
        transforms.ToTensor(),
        _CLIP_NORMALIZE,
    ])


def _make_loaders(
    data_dir: str,
    preprocess,
    batch_size: int,
    num_workers: int,
) -> tuple[DataLoader, DataLoader, list[str]]:
    train_ds = InstrumentDataset(data_dir, split="train", transform=_make_train_transform())
    val_ds = InstrumentDataset(data_dir, split="val", transform=preprocess)  # val은 augmentation 없이
    pin = torch.cuda.is_available()
    kw = dict(batch_size=batch_size, num_workers=num_workers, pin_memory=pin)
    return (
        DataLoader(train_ds, shuffle=True, **kw),
        DataLoader(val_ds, shuffle=False, **kw),
        train_ds.label_names,
    )


@torch.no_grad()
def _extract_features(
    clip_model: nn.Module,
    loader: DataLoader,
    device: str,
) -> tuple[torch.Tensor, torch.Tensor]:
    """CLIP 인코더로 전체 데이터셋 특징 벡터 추출 (linear probe 용)."""
    clip_model.eval()
    feats_list, labels_list = [], []
    for images, labels in loader:
        feats = clip_model.encode_image(images.to(device))
        feats = feats / feats.norm(dim=-1, keepdim=True)
        feats_list.append(feats.cpu())
        labels_list.append(labels)
    return torch.cat(feats_list), torch.cat(labels_list)


def _train_linear_probe(
    clip_model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    n_classes: int,
    device: str,
    epochs: int,
    lr: float,
) -> tuple[nn.Linear, float]:
    print("특징 추출 중 (train)...")
    train_feats, train_labels = _extract_features(clip_model, train_loader, device)
    print("특징 추출 중 (val)...")
    val_feats, val_labels = _extract_features(clip_model, val_loader, device)

    embed_dim = train_feats.shape[1]
    head = nn.Linear(embed_dim, n_classes).to(device)
    optimizer = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=0.01)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)
    criterion = nn.CrossEntropyLoss()

    batch_size = 256
    best_acc, best_state = 0.0, None

    for epoch in range(1, epochs + 1):
        head.train()
        perm = torch.randperm(len(train_feats))
        sf = train_feats[perm].to(device)
        sl = train_labels[perm].to(device)
        total_loss = 0.0

        for i in range(0, len(sf), batch_size):
            bf, bl = sf[i:i + batch_size], sl[i:i + batch_size]
            optimizer.zero_grad()
            loss = criterion(head(bf), bl)
            loss.backward()
            optimizer.step()
            total_loss += loss.item() * len(bf)

        scheduler.step()

        head.eval()
        with torch.no_grad():
            val_acc = (head(val_feats.to(device)).argmax(1).cpu() == val_labels).float().mean().item()

        print(f"Epoch {epoch:3d}/{epochs}  loss={total_loss/len(sf):.4f}  val_acc={val_acc:.1%}")

        if val_acc > best_acc:
            best_acc = val_acc
            best_state = {k: v.clone() for k, v in head.state_dict().items()}

    head.load_state_dict(best_state)
    return head, best_acc


def _train_full(
    clip_model: nn.Module,
    head: nn.Linear,
    train_loader: DataLoader,
    val_loader: DataLoader,
    device: str,
    epochs: int,
    lr_backbone: float,
    lr_head: float,
) -> float:
    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.AdamW(
        [
            {"params": clip_model.visual.parameters(), "lr": lr_backbone},
            {"params": head.parameters(), "lr": lr_head},
        ],
        weight_decay=0.01,
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)

    best_acc = 0.0
    best_clip_state, best_head_state = None, None

    for epoch in range(1, epochs + 1):
        clip_model.train()
        head.train()
        total_loss, n = 0.0, 0

        for images, labels in train_loader:
            images, labels = images.to(device), labels.to(device)
            optimizer.zero_grad()
            feats = clip_model.encode_image(images)
            feats = feats / feats.norm(dim=-1, keepdim=True)
            loss = criterion(head(feats), labels)
            loss.backward()
            optimizer.step()
            torch.nn.utils.clip_grad_norm_(
                list(clip_model.visual.parameters()) + list(head.parameters()), max_norm=1.0
            )
            total_loss += loss.item() * len(images)
            n += len(images)

        scheduler.step()

        clip_model.eval()
        head.eval()
        correct, total = 0, 0
        with torch.no_grad():
            for images, labels in val_loader:
                images, labels = images.to(device), labels.to(device)
                feats = clip_model.encode_image(images)
                feats = feats / feats.norm(dim=-1, keepdim=True)
                correct += (head(feats).argmax(1) == labels).sum().item()
                total += len(labels)

        val_acc = correct / total
        print(f"Epoch {epoch:3d}/{epochs}  loss={total_loss/n:.4f}  val_acc={val_acc:.1%}")

        if val_acc > best_acc:
            best_acc = val_acc
            best_clip_state = {k: v.clone() for k, v in clip_model.state_dict().items()}
            best_head_state = {k: v.clone() for k, v in head.state_dict().items()}

    clip_model.load_state_dict(best_clip_state)
    head.load_state_dict(best_head_state)
    return best_acc


def main() -> None:
    parser = argparse.ArgumentParser(description="CLIP 악기 분류기 파인튜닝")
    parser.add_argument("--data_dir", default="./data", help="데이터 디렉토리 (기본: ./data)")
    parser.add_argument("--output", default="./bandi_instrument.pt", help="체크포인트 저장 경로")
    parser.add_argument("--model", default="ViT-B-32", help="CLIP 모델 (기본: ViT-B-32)")
    parser.add_argument("--pretrained", default="openai")
    parser.add_argument("--epochs", type=int, default=None)
    parser.add_argument("--batch_size", type=int, default=64)
    parser.add_argument("--lr", type=float, default=None, help="학습률 (미지정 시 모드별 기본값)")
    parser.add_argument("--num_workers", type=int, default=0)
    parser.add_argument("--full", action="store_true", help="CLIP 전체 파인튜닝 (기본: linear probe)")
    parser.add_argument("--device", default=None)
    args = parser.parse_args()

    device = args.device or ("cuda" if torch.cuda.is_available() else "cpu")
    print(f"device: {device}")

    try:
        import open_clip
    except ImportError:
        raise SystemExit("open_clip 설치 필요: pip install open-clip-torch")

    clip_model, _, preprocess = open_clip.create_model_and_transforms(
        args.model, pretrained=args.pretrained
    )
    clip_model = clip_model.to(device)

    train_loader, val_loader, label_names = _make_loaders(
        args.data_dir, preprocess, args.batch_size, args.num_workers
    )
    n_classes = len(label_names)
    print(f"클래스 ({n_classes}개): {label_names}")
    print(f"train: {len(train_loader.dataset)}장  val: {len(val_loader.dataset)}장")

    # embed_dim 자동 감지
    with torch.no_grad():
        dummy = torch.zeros(1, 3, 224, 224).to(device)
        embed_dim = clip_model.encode_image(dummy).shape[-1]

    head = nn.Linear(embed_dim, n_classes).to(device)

    if not args.full:
        epochs = args.epochs or 30
        lr = args.lr or 1e-3
        print(f"\nLinear probe — epochs={epochs}, lr={lr}")
        for p in clip_model.parameters():
            p.requires_grad_(False)
        head, best_acc = _train_linear_probe(
            clip_model, train_loader, val_loader, n_classes, device, epochs, lr
        )
        clip_state = None
        mode = "linear"
    else:
        epochs = args.epochs or 10
        lr_backbone = args.lr or 5e-6
        lr_head = lr_backbone * 20
        print(f"\nFull fine-tune — epochs={epochs}, backbone lr={lr_backbone}, head lr={lr_head}")
        best_acc = _train_full(
            clip_model, head, train_loader, val_loader, device, epochs, lr_backbone, lr_head
        )
        clip_state = clip_model.state_dict()
        mode = "full"

    print(f"\n최고 val_acc: {best_acc:.1%}")

    checkpoint: dict = {
        "model_name": args.model,
        "pretrained": args.pretrained,
        "label_names": label_names,
        "mode": mode,
        "head_state_dict": head.state_dict(),
    }
    if clip_state is not None:
        checkpoint["clip_state_dict"] = clip_state

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(checkpoint, output_path)
    print(f"체크포인트 저장: {output_path}")


if __name__ == "__main__":
    main()
