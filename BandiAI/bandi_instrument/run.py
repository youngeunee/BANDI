"""
로컬 실행 진입점.

이미지 파일:
    python -m bandi_instrument.run --image photo.jpg

웹캠 (스페이스바로 촬영):
    python -m bandi_instrument.run --camera

옵션:
    --model      CLIP 모델명 (기본: ViT-B-32 / 더 정확: ViT-L-14)
    --threshold  이 값 미만이면 '불확실' 처리 (기본: 0.4)
"""
from __future__ import annotations

import argparse

from bandi_instrument.classifier import LABEL_KO, InstrumentClassifier


def _resolve_instrument(best_label: str, best_prob: float, threshold: float) -> str:
    """threshold 미달이거나 none이 1위면 guitar 반환."""
    if best_prob < threshold or best_label == "none":
        return "guitar"
    return best_label


def _print_scores(scores: dict[str, float]) -> None:
    sorted_scores = sorted(scores.items(), key=lambda x: x[1], reverse=True)
    for label, prob in sorted_scores:
        bar = "█" * int(prob * 40)
        ko = LABEL_KO.get(label, label)
        print(f"  {ko:8s} ({label:6s}): {prob:5.1%}  {bar}")


def _run_image(classifier: InstrumentClassifier, image_path: str, threshold: float) -> None:
    scores = classifier.classify_all(image_path)
    best_label, best_prob = max(scores.items(), key=lambda x: x[1])

    print("\n[분류 결과]")
    _print_scores(scores)

    result = _resolve_instrument(best_label, best_prob, threshold)
    ko = LABEL_KO.get(result, result)
    if result == best_label:
        print(f"\n=> {ko} ({best_prob:.1%})")
    else:
        print(f"\n=> {ko} (대체 — 최고: {LABEL_KO.get(best_label, best_label)} {best_prob:.1%})")


def _run_camera(classifier: InstrumentClassifier, threshold: float) -> None:
    try:
        import cv2
    except ImportError:
        raise SystemExit("웹캠 모드에는 opencv-python 필요: pip install opencv-python")

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        raise SystemExit("카메라를 열 수 없습니다.")

    print("웹캠 모드 — [스페이스바]: 분류  [q]: 종료")

    last_result: str = ""
    while True:
        ret, frame = cap.read()
        if not ret:
            break

        if last_result:
            cv2.putText(frame, last_result, (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (0, 200, 0), 2)

        cv2.imshow("bandi_instrument — SPACE: classify  Q: quit", frame)
        key = cv2.waitKey(1) & 0xFF

        if key == ord("q"):
            break
        elif key == ord(" "):
            from PIL import Image
            import numpy as np

            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            pil_image = Image.fromarray(rgb)

            scores = classifier.classify_all(pil_image)
            best_label, best_prob = max(scores.items(), key=lambda x: x[1])
            ko = LABEL_KO.get(best_label, best_label)

            print("\n[분류 결과]")
            _print_scores(scores)

            result = _resolve_instrument(best_label, best_prob, threshold)
            ko = LABEL_KO.get(result, result)
            if result == best_label:
                last_result = f"{ko} {best_prob:.0%}"
                print(f"=> {ko} ({best_prob:.1%})")
            else:
                last_result = f"{ko} (대체)"
                print(f"=> {ko} (대체 — 최고: {LABEL_KO.get(best_label, best_label)} {best_prob:.1%})")

    cap.release()
    cv2.destroyAllWindows()


def main() -> None:
    parser = argparse.ArgumentParser(description="악기 감지 (CLIP 제로샷)")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--image", type=str, help="이미지 파일 경로")
    group.add_argument("--camera", action="store_true", help="웹캠 사용")
    parser.add_argument("--model", default="ViT-B-32", help="CLIP 모델 (기본: ViT-B-32)")
    parser.add_argument("--threshold", type=float, default=0.4, help="확률 임계값 (기본: 0.4)")
    parser.add_argument("--checkpoint", default="./bandi_instrument.pt", help="체크포인트 경로 (기본: ./bandi_instrument.pt)")
    args = parser.parse_args()

    from pathlib import Path
    if Path(args.checkpoint).exists():
        classifier = InstrumentClassifier.from_checkpoint(args.checkpoint)
    else:
        print(f"[경고] 체크포인트 없음 ({args.checkpoint}), 제로샷 모드로 실행")
        classifier = InstrumentClassifier(model_name=args.model)

    if args.image:
        _run_image(classifier, args.image, args.threshold)
    else:
        _run_camera(classifier, args.threshold)


if __name__ == "__main__":
    main()
