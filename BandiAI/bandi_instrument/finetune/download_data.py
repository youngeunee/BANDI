"""
Open Images V7에서 악기 이미지 다운로드.

사용법:
    python -m bandi_instrument.finetune.download_data --output ./data --max_samples 500

설치:
    pip install fiftyone
"""
from __future__ import annotations

import argparse
import shutil
from pathlib import Path

# Open Images 클래스명 → 우리 레이블
OPENIMAGES_MAP: dict[str, str] = {
    "Guitar":      "guitar",
    "Piano":       "piano",
    "Drum":        "drums",
    "Bass guitar": "bass",
}
_INSTRUMENT_CLASSES = set(OPENIMAGES_MAP.keys())


def _copy_samples(dataset, dest_dir: Path, limit: int) -> int:
    count = 0
    for sample in dataset.iter_samples():
        if count >= limit:
            break
        src = Path(sample.filepath)
        dst = dest_dir / src.name
        if not dst.exists():
            shutil.copy2(src, dst)
            count += 1
    return count


def download(output_dir: Path, max_samples: int = 500) -> None:
    try:
        import fiftyone as fo
        import fiftyone.zoo as foz
    except ImportError:
        raise SystemExit("fiftyone 설치 필요: pip install fiftyone")

    output_dir = Path(output_dir)

    # 악기 클래스 다운로드
    for oi_class, label in OPENIMAGES_MAP.items():
        class_dir = output_dir / label
        class_dir.mkdir(parents=True, exist_ok=True)

        existing = sum(1 for _ in class_dir.iterdir() if _.suffix.lower() in {".jpg", ".jpeg", ".png"})
        need = max_samples - existing
        if need <= 0:
            print(f"[{label}] 이미 {existing}장 있음, 스킵")
            continue

        print(f"[{label}] '{oi_class}' {need}장 다운로드 중...")
        ds_name = f"bandi_dl_{label}"
        if fo.dataset_exists(ds_name):
            fo.delete_dataset(ds_name)

        dataset = foz.load_zoo_dataset(
            "open-images-v7",
            splits=["train", "validation"],
            label_types=["detections"],
            classes=[oi_class],
            max_samples=need,
            dataset_name=ds_name,
        )
        count = _copy_samples(dataset, class_dir, need)
        fo.delete_dataset(ds_name)
        print(f"  → {count}장 저장 (총 {existing + count}장)")

    # none 클래스: 악기가 없는 Person 이미지
    none_dir = output_dir / "none"
    none_dir.mkdir(exist_ok=True)
    existing = sum(1 for _ in none_dir.iterdir() if _.suffix.lower() in {".jpg", ".jpeg", ".png"})
    need = max_samples - existing
    if need <= 0:
        print(f"[none] 이미 {existing}장 있음, 스킵")
    else:
        print(f"[none] Person 이미지(악기 없는 것) {need}장 다운로드 중...")
        ds_name = "bandi_dl_none"
        if fo.dataset_exists(ds_name):
            fo.delete_dataset(ds_name)

        # 여유있게 많이 받아서 필터링
        dataset = foz.load_zoo_dataset(
            "open-images-v7",
            splits=["train"],
            label_types=["detections"],
            classes=["Person"],
            max_samples=need * 4,
            dataset_name=ds_name,
        )
        count = 0
        for sample in dataset.iter_samples():
            if count >= need:
                break
            dets = sample.get_field("ground_truth")
            if dets is None:
                continue
            labels_in_image = {d.label for d in dets.detections}
            if labels_in_image.isdisjoint(_INSTRUMENT_CLASSES):
                src = Path(sample.filepath)
                dst = none_dir / src.name
                if not dst.exists():
                    shutil.copy2(src, dst)
                    count += 1
        fo.delete_dataset(ds_name)
        print(f"  → {count}장 저장")

    # 결과 요약
    print("\n[데이터 요약]")
    for d in sorted(output_dir.iterdir()):
        if d.is_dir():
            n = sum(1 for f in d.iterdir() if f.suffix.lower() in {".jpg", ".jpeg", ".png"})
            print(f"  {d.name:10s}: {n}장")


def main() -> None:
    parser = argparse.ArgumentParser(description="Open Images V7 악기 이미지 다운로드")
    parser.add_argument("--output", default="./data", help="저장 디렉토리 (기본: ./data)")
    parser.add_argument("--max_samples", type=int, default=500, help="클래스당 최대 샘플 수 (기본: 500)")
    args = parser.parse_args()
    download(Path(args.output), max_samples=args.max_samples)


if __name__ == "__main__":
    main()
