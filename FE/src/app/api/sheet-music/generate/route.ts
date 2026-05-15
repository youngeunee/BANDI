import { NextResponse } from "next/server";

import { getBasicUrl } from "@/shared/config/env";

const BACKEND_GENERATE_PATH =
  process.env.API_SHEET_MUSIC_GENERATE_PATH?.trim() ||
  "/api/sheet-music/generate";

export async function POST(request: Request) {
  const base = getBasicUrl();
  if (!base) {
    return NextResponse.json(
      { error: "서버에 BASE_URL이 설정되어 있지 않습니다." },
      { status: 503 },
    );
  }

  const url = `${base}${BACKEND_GENERATE_PATH.startsWith("/") ? "" : "/"}${BACKEND_GENERATE_PATH}`;

  const formData = await request.formData();

  const upstream = await fetch(url, {
    method: "POST",
    body: formData,
  });

  const text = await upstream.text();
  const contentType =
    upstream.headers.get("content-type") ?? "application/json";

  return new NextResponse(text, {
    status: upstream.status,
    headers: { "content-type": contentType },
  });
}
