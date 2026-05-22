import type { Metadata } from "next";

import { AttendanceAutoCapture } from "@/views/attendance/AttendanceAutoCapture";
import { AttendanceRouteScaffold } from "@/views/attendance";

export const metadata: Metadata = {
  title: "Bandi 시작",
};

type PageProps = {
  searchParams: Promise<{ debug?: string }>;
};

/**
 * PWA start_url — 등록 여부와 관계없이 얼굴 인증 + AI 악기 인식 후 메인
 */
export default async function AttendanceLaunchPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const debug = sp.debug === "1";

  if (debug) {
    return (
      <AttendanceRouteScaffold
        title="Bandi 시작"
        step="디버그 — 촬영본·API 로그 확인"
      >
        <AttendanceAutoCapture mode="pwa-start" title="Bandi PWA" debug />
      </AttendanceRouteScaffold>
    );
  }

  return <AttendanceAutoCapture mode="pwa-start" title="Bandi" />;
}
