"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  ATTENDANCE_FACE_PATHS,
  ATTENDANCE_LAUNCH_PATH,
  FACE_ENROLLED_STORAGE_KEY,
} from "@/shared/config/attendance-routes";

import styles from "./PwaLaunchGate.module.css";

function isPwaStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * PWA start_url 진입 — 최초(미등록)면 얼굴 등록(자동 촬영), 이미 등록면 메인으로
 */
export function PwaLaunchGate() {
  const router = useRouter();
  const [message, setMessage] = useState("PWA 시작 중…");

  useEffect(() => {
    const enrolled =
      typeof window !== "undefined" &&
      window.localStorage.getItem(FACE_ENROLLED_STORAGE_KEY) === "1";

    if (enrolled) {
      setMessage("얼굴 등록됨 — 메인으로 이동합니다.");
      router.replace("/");
      return;
    }

    const pwa = isPwaStandalone();
    setMessage(
      pwa
        ? "최초 실행 — 얼굴 등록(카메라)으로 이동합니다."
        : "미등록 — 얼굴 등록(카메라)으로 이동합니다.",
    );
    const q = new URLSearchParams({ returnTo: "/" });
    router.replace(`${ATTENDANCE_FACE_PATHS.enroll}?${q.toString()}`);
  }, [router]);

  return (
    <div className={styles.root}>
      <p className={styles.title}>Bandi 출석</p>
      <p className={styles.msg}>{message}</p>
      <p className={styles.hint}>
        PWA 진입 경로: <code>{ATTENDANCE_LAUNCH_PATH}</code>
      </p>
    </div>
  );
}
