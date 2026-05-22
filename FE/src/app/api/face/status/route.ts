import { NextResponse } from "next/server";

/** 등록 여부 — BE 연동 전. 클라이언트 localStorage와 함께 사용 */
export async function GET() {
  return NextResponse.json({
    enrolled: false,
    stub: true,
    note: "BE 미연동. 클라이언트 localStorage(bandi_face_enrolled)를 우선합니다.",
  });
}
