"""
얼굴 등록 및 인식 CLI.

[등록] 이미지로:
    python -m bandi_instrument.run_face enroll --name "홍길동" --image photo.jpg
    python -m bandi_instrument.run_face enroll --name "홍길동" --image a.jpg b.jpg c.jpg

[등록] 웹캠으로 (스페이스바로 캡처):
    python -m bandi_instrument.run_face enroll --name "홍길동" --camera

[인식] 이미지:
    python -m bandi_instrument.run_face verify --image photo.jpg

[인식] 웹캠 실시간:
    python -m bandi_instrument.run_face verify --camera

[등록 목록 확인]:
    python -m bandi_instrument.run_face list

[등록 삭제]:
    python -m bandi_instrument.run_face remove --name "홍길동"
"""
from __future__ import annotations

import argparse
from pathlib import Path

from bandi_instrument.face_recognizer import FaceRecognizer

DEFAULT_PROFILE = "./face_profiles.pkl"


def _cmd_enroll(args) -> None:
    recognizer = FaceRecognizer()
    if Path(args.profile).exists():
        recognizer.load(args.profile)

    if args.image:
        for img_path in args.image:
            recognizer.enroll(args.name, img_path)
    elif args.camera:
        _enroll_from_camera(recognizer, args.name)
    else:
        raise SystemExit("--image 또는 --camera 중 하나를 지정하세요.")

    recognizer.save(args.profile)


def _enroll_from_camera(recognizer: FaceRecognizer, name: str) -> None:
    try:
        import cv2
    except ImportError:
        raise SystemExit("opencv-python 설치 필요: pip install opencv-python")

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        raise SystemExit("카메라를 열 수 없습니다.")

    count = 0
    print(f"[{name}] 얼굴 등록 — 스페이스바: 캡처  Q: 완료")

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        msg = f"{name}: {count}장 등록됨"
        cv2.putText(frame, msg, (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 200, 0), 2)
        cv2.imshow("얼굴 등록 — SPACE: 캡처  Q: 완료", frame)
        key = cv2.waitKey(1) & 0xFF

        if key == ord("q"):
            break
        elif key == ord(" "):
            from PIL import Image
            import numpy as np
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            ok = recognizer.enroll(name, Image.fromarray(rgb))
            if ok:
                count += 1

    cap.release()
    cv2.destroyAllWindows()
    print(f"등록 완료: {count}장")


def _cmd_verify_image(args) -> None:
    recognizer = FaceRecognizer()
    if not Path(args.profile).exists():
        raise SystemExit(f"프로파일 없음: {args.profile} — 먼저 enroll 하세요.")
    recognizer.load(args.profile)

    scores = recognizer.verify_all(args.image)
    if not scores:
        print("얼굴 감지 실패 또는 등록된 사람 없음")
        return

    sorted_scores = sorted(scores.items(), key=lambda x: x[1], reverse=True)
    print("\n[유사도]")
    for name, sim in sorted_scores:
        bar = "█" * int(sim * 40)
        print(f"  {name:12s}: {sim:.1%}  {bar}")

    best_name, best_sim = sorted_scores[0]
    if best_sim >= args.threshold:
        print(f"\n=> 일치: {best_name} ({best_sim:.1%})")
    else:
        print(f"\n=> 일치하는 사람 없음 (최고 유사도: {best_name} {best_sim:.1%})")


def _cmd_verify_camera(args) -> None:
    try:
        import cv2
    except ImportError:
        raise SystemExit("opencv-python 설치 필요: pip install opencv-python")

    recognizer = FaceRecognizer()
    if not Path(args.profile).exists():
        raise SystemExit(f"프로파일 없음: {args.profile} — 먼저 enroll 하세요.")
    recognizer.load(args.profile)

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        raise SystemExit("카메라를 열 수 없습니다.")

    print("실시간 인식 — 스페이스바: 인식  Q: 종료")
    last_result = ""

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        if last_result:
            cv2.putText(frame, last_result, (10, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.1, (0, 200, 0), 2)

        cv2.imshow("얼굴 인식 — SPACE: 인식  Q: 종료", frame)
        key = cv2.waitKey(1) & 0xFF

        if key == ord("q"):
            break
        elif key == ord(" "):
            from PIL import Image
            import numpy as np
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            name, sim = recognizer.verify(Image.fromarray(rgb), threshold=args.threshold)

            if name:
                last_result = f"{name}  {sim:.0%}"
                print(f"=> 일치: {name} ({sim:.1%})")
            else:
                last_result = f"모름  {sim:.0%}"
                print(f"=> 일치 없음 (최고: {sim:.1%})")

    cap.release()
    cv2.destroyAllWindows()


def _cmd_list(args) -> None:
    if not Path(args.profile).exists():
        print("등록된 사람 없음")
        return
    recognizer = FaceRecognizer()
    recognizer.load(args.profile)
    names = recognizer.enrolled_names
    if not names:
        print("등록된 사람 없음")
    else:
        print(f"등록된 사람 ({len(names)}명):")
        for name in names:
            count = recognizer._raw[name][1]
            print(f"  - {name} ({count}장)")


def _cmd_remove(args) -> None:
    if not Path(args.profile).exists():
        raise SystemExit(f"프로파일 없음: {args.profile}")
    recognizer = FaceRecognizer()
    recognizer.load(args.profile)
    recognizer.remove(args.name)
    recognizer.save(args.profile)


def main() -> None:
    parser = argparse.ArgumentParser(description="얼굴 등록 및 인식")
    parser.add_argument("--profile", default=DEFAULT_PROFILE, help=f"프로파일 저장 경로 (기본: {DEFAULT_PROFILE})")
    parser.add_argument("--threshold", type=float, default=0.4, help="유사도 임계값 (기본: 0.4)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    # enroll
    p_enroll = sub.add_parser("enroll", help="얼굴 등록")
    p_enroll.add_argument("--name", required=True, help="등록할 이름")
    src = p_enroll.add_mutually_exclusive_group(required=True)
    src.add_argument("--image", nargs="+", help="이미지 파일 경로 (여러 장 가능)")
    src.add_argument("--camera", action="store_true", help="웹캠으로 등록")

    # verify
    p_verify = sub.add_parser("verify", help="동일인 확인")
    src2 = p_verify.add_mutually_exclusive_group(required=True)
    src2.add_argument("--image", help="이미지 파일 경로")
    src2.add_argument("--camera", action="store_true", help="웹캠 실시간 인식")

    # list / remove
    sub.add_parser("list", help="등록된 사람 목록")
    p_remove = sub.add_parser("remove", help="등록 삭제")
    p_remove.add_argument("--name", required=True)

    args = parser.parse_args()

    if args.cmd == "enroll":
        _cmd_enroll(args)
    elif args.cmd == "verify":
        if args.image:
            _cmd_verify_image(args)
        else:
            _cmd_verify_camera(args)
    elif args.cmd == "list":
        _cmd_list(args)
    elif args.cmd == "remove":
        _cmd_remove(args)


if __name__ == "__main__":
    main()
