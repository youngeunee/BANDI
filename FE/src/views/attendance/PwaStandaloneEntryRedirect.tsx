"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { ATTENDANCE_LAUNCH_PATH } from "@/shared/config/attendance-routes";
import { isPwaStandalone } from "@/shared/lib/pwa/is-pwa-standalone";

/**
 * 예전 PWA(start_url=/) 설치본 → launch 로 보냄 (등록 여부 무관, 항상 얼굴·악기 인식)
 */
export function PwaStandaloneEntryRedirect() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (pathname !== "/") return;
    if (!isPwaStandalone()) return;
    router.replace(ATTENDANCE_LAUNCH_PATH);
  }, [pathname, router]);

  return null;
}
