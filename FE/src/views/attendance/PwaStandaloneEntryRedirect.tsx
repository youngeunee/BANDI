"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import {
  ATTENDANCE_LAUNCH_PATH,
  isPwaSessionRecognized,
} from "@/shared/config/attendance-routes";
import { isPwaStandalone } from "@/shared/lib/pwa/is-pwa-standalone";

/**
 * 예전 PWA(start_url=/) 설치본 — 홈(/) 첫 진입만 launch 로 보냄.
 * 인식 완료 후 `/?instrument=` 로 온 경우는 리다이렉트하지 않음 (무한 루프 방지).
 */
export function PwaStandaloneEntryRedirect() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (pathname !== "/") return;
    if (!isPwaStandalone()) return;
    if (isPwaSessionRecognized()) return;

    const hasInstrument =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("instrument");
    if (hasInstrument) return;

    router.replace(ATTENDANCE_LAUNCH_PATH);
  }, [pathname, router]);

  return null;
}
