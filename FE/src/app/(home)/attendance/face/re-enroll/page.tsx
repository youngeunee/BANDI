import type { Metadata } from "next";

import { AttendanceAutoCapture } from "@/views/attendance/AttendanceAutoCapture";
import { AttendanceRouteScaffold } from "@/views/attendance";

export const metadata: Metadata = {
  title: "얼굴 재등록",
};

type PageProps = {
  searchParams: Promise<{ returnTo?: string; debug?: string }>;
};

export default async function AttendanceFaceReEnrollPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const returnTo = typeof sp.returnTo === "string" ? sp.returnTo : null;
  const debug = sp.debug === "1";

  return (
    <AttendanceRouteScaffold title="얼굴 재등록" step="열자마자 카메라 · 자동 촬영 · 재등록">
      <AttendanceAutoCapture
        mode="re-enroll"
        returnTo={returnTo}
        title="얼굴 재등록"
        debug={debug}
      />
    </AttendanceRouteScaffold>
  );
}
