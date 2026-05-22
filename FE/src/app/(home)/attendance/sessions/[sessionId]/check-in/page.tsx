import type { Metadata } from "next";

import { AttendanceAutoCapture } from "@/views/attendance/AttendanceAutoCapture";
import { AttendanceRouteScaffold } from "@/views/attendance";

type PageProps = {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ debug?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { sessionId } = await params;
  return { title: `출석 확인 · ${sessionId}` };
}

export default async function AttendanceCheckInPage({ params, searchParams }: PageProps) {
  const { sessionId } = await params;
  const sp = await searchParams;
  const debug = sp.debug === "1";

  return (
    <AttendanceRouteScaffold
      title="출석 확인"
      step="URL 접속 시 카메라 권한 · 자동 촬영 · 출석 기록"
      sessionId={sessionId}
    >
      <AttendanceAutoCapture
        mode="check-in"
        sessionId={sessionId}
        title="출석 확인"
        debug={debug}
      />
    </AttendanceRouteScaffold>
  );
}
