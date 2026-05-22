import type { Metadata } from "next";
import Link from "next/link";

import {
  ATTENDANCE_FACE_PATHS,
  ATTENDANCE_SESSION_PATHS,
} from "@/shared/config/attendance-routes";
import { AttendanceRouteScaffold } from "@/views/attendance";

export const metadata: Metadata = {
  title: "출석 · 연주",
};

export default function AttendanceHubPage() {
  return (
    <AttendanceRouteScaffold
      title="출석 · 연주 (태블릿)"
      step="1회 얼굴 등록 후, 세션마다 출석·연주 확인"
    >
      <p>등록이 없으면 먼저 얼굴 등록으로 이동합니다.</p>
      <ul>
        <li>
          <Link href={ATTENDANCE_FACE_PATHS.enroll}>얼굴 등록 (1회)</Link>
        </li>
        <li>
          <Link href={ATTENDANCE_SESSION_PATHS.list}>오늘 세션</Link>
        </li>
      </ul>
    </AttendanceRouteScaffold>
  );
}
