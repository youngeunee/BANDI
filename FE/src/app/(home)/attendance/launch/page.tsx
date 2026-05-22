import type { Metadata } from "next";

import { PwaLaunchGate } from "@/views/attendance/PwaLaunchGate";

export const metadata: Metadata = {
  title: "Bandi 시작",
};

/** PWA manifest start_url — 최초는 얼굴 등록(자동 촬영)으로 분기 */
export default function AttendanceLaunchPage() {
  return <PwaLaunchGate />;
}
