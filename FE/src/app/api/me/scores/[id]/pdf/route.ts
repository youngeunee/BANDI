import { NextResponse } from "next/server";

import { getBasicUrl } from "@/shared/config/env";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 내 악보 PDF — 백엔드(302→S3)를 서버에서 따라가 바이트를 내려줍니다.
 * 브라우저 pdf.js가 S3 cross-origin/CORS 없이 same-origin(3000)으로 로드합니다.
 */
export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return new NextResponse("Invalid score id", { status: 400 });
  }

  const base = getBasicUrl();
  if (!base) {
    return NextResponse.json(
      { error: "서버에 BASE_URL이 설정되어 있지 않습니다." },
      { status: 503 },
    );
  }

  const authorization = request.headers.get("authorization")?.trim();
  if (!authorization) {
    return new NextResponse("Authorization required", { status: 401 });
  }

  const upstreamUrl = `${base.replace(/\/$/, "")}/api/v1/me/scores/${id}/download`;

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: { Authorization: authorization },
      redirect: "follow",
      cache: "no-store",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Upstream fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  if (!upstream.ok) {
    const text = await upstream.text();
    const contentType = upstream.headers.get("content-type") ?? "text/plain";
    return new NextResponse(text, { status: upstream.status, headers: { "content-type": contentType } });
  }

  const body = await upstream.arrayBuffer();
  const contentType = upstream.headers.get("content-type") ?? "application/pdf";

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
    },
  });
}
