import type { Metadata } from "next";
import Link from "next/link";

import { ATTENDANCE_SESSION_PATHS } from "@/shared/config/attendance-routes";
import { AttendanceRouteScaffold } from "@/views/attendance";

type PageProps = {
  params: Promise<{ sessionId: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { sessionId } = await params;
  return { title: `세션 ${sessionId}` };
}

export default async function AttendanceSessionDetailPage({ params }: PageProps) {
  const { sessionId } = await params;
  return (
    <AttendanceRouteScaffold
      title="세션 상세"
      step="출석·연주 확인 진입 (태블릿 홈)"
      sessionId={sessionId}
    >
      <ul>
        <li>
          <Link href={ATTENDANCE_SESSION_PATHS.checkIn(sessionId)}>출석 확인</Link>
        </li>
        <li>
          <Link href={ATTENDANCE_SESSION_PATHS.performance(sessionId)}>
            연주자 확인
          </Link>
        </li>
      </ul>
    </AttendanceRouteScaffold>
  );
}
