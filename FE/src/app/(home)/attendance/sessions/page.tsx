import type { Metadata } from "next";

import { ATTENDANCE_API_PATHS } from "@/shared/config/attendance-routes";
import { AttendanceRouteScaffold } from "@/views/attendance";

export const metadata: Metadata = {
  title: "세션 목록",
};

export default function AttendanceSessionsPage() {
  return (
    <AttendanceRouteScaffold
      title="세션 목록"
      step="수업·연주 QR/알림 링크로 세션 상세 진입"
    >
      <p>
        API: <code>{ATTENDANCE_API_PATHS.sessions}</code>
      </p>
    </AttendanceRouteScaffold>
  );
}
